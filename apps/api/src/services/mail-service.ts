// Fatia 10 — e-mail das notificações (§9.2) pelo SMTP da organização.
// Decisão do Igor (10/12/2026): o Admin cadastra o SMTP; a fila tenta de novo
// quando falha (até MAIL_MAX_ATTEMPTS, com espera crescente); sem SMTP, só o
// aviso no sistema. A senha fica cifrada e nunca volta na API.
import nodemailer from "nodemailer";
import { sql } from "drizzle-orm";
import { MAIL_MAX_ATTEMPTS, NOTIFICATION_KIND_LABELS, type NotificationKind } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { decryptSecret, encryptSecret, secretKey } from "../lib/secret.js";

export interface SmtpInput {
  host: string;
  port: number;
  secure: boolean;
  username?: string | null | undefined;
  /** undefined = mantém a atual; null ou "" = remove. */
  password?: string | null | undefined;
  fromAddress: string;
}

export interface SmtpDto {
  configured: boolean;
  host: string | null;
  port: number | null;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  fromAddress: string | null;
}

interface SmtpRow {
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  password_enc: string | null;
  from_address: string;
}

async function loadSmtp(tx: Tx): Promise<SmtpRow | null> {
  const r = await tx.execute<SmtpRow & Record<string, unknown>>(
    sql`select host, port, secure, username, password_enc, from_address from org_smtp where org_id = app_org_id()`,
  );
  return r.rows[0] ?? null;
}

function toDto(r: SmtpRow | null): SmtpDto {
  return r
    ? { configured: true, host: r.host, port: r.port, secure: r.secure, username: r.username, hasPassword: !!r.password_enc, fromAddress: r.from_address }
    : { configured: false, host: null, port: null, secure: false, username: null, hasPassword: false, fromAddress: null };
}

export function getSmtp(db: Db, auth: AuthCtx): Promise<SmtpDto> {
  assertCan(auth, "manageSmtp");
  return withTx(db, dbCtx(auth), async (tx) => toDto(await loadSmtp(tx)));
}

export function saveSmtp(db: Db, auth: AuthCtx, input: SmtpInput): Promise<SmtpDto> {
  assertCan(auth, "manageSmtp");
  return withTx(db, dbCtx(auth), async (tx) => {
    const cur = await loadSmtp(tx);
    let enc = cur?.password_enc ?? null;
    if (input.password !== undefined) enc = input.password ? encryptSecret(input.password, secretKey()) : null;
    await tx.execute(
      sql`insert into org_smtp (host, port, secure, username, password_enc, from_address)
          values (${input.host}, ${input.port}, ${input.secure}, ${input.username || null}, ${enc}, ${input.fromAddress})
          on conflict (org_id) do update set host = excluded.host, port = excluded.port, secure = excluded.secure,
            username = excluded.username, password_enc = excluded.password_enc, from_address = excluded.from_address`,
    );
    return toDto(await loadSmtp(tx));
  });
}

function transport(cfg: SmtpRow) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    ...(cfg.username ? { auth: { user: cfg.username, pass: cfg.password_enc ? decryptSecret(cfg.password_enc, secretKey()) : "" } } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/** Envia um e-mail de teste ao próprio Admin. */
export function sendTestMail(db: Db, auth: AuthCtx): Promise<{ to: string }> {
  assertCan(auth, "manageSmtp");
  return withTx(db, dbCtx(auth), async (tx) => {
    const cfg = await loadSmtp(tx);
    if (!cfg) throw new RuleError(422, "VALIDATION", "Cadastre o servidor de e-mail antes do teste.", ["Servidor SMTP cadastrado"]);
    const me = await tx.execute<{ email: string } & Record<string, unknown>>(
      sql`select p.email from app_user u join person p on p.id = u.person_id where u.id = ${auth.userId}`,
    );
    const to = me.rows[0]!.email;
    try {
      await transport(cfg).sendMail({ from: cfg.from_address, to, subject: "Sprezza: teste do servidor de e-mail", text: "O Sprezza consegue enviar e-mails por este servidor." });
    } catch (e) {
      throw new RuleError(422, "VALIDATION", "O servidor de e-mail recusou ou não respondeu.", [(e as Error).message]);
    }
    return { to };
  });
}

// ---------------------------------------------------------------- fila

interface Pending {
  id: string;
  kind: NotificationKind;
  title: string;
  payload: Record<string, unknown>;
  attempts: number;
  email: string;
  project: string | null;
}

const LEVEL: Record<string, string> = { green: "verde", amber: "âmbar", red: "vermelho", n_a: "não se aplica" };
const num = (v: unknown, d = 2) => (typeof v === "number" ? v.toFixed(d).replace(".", ",") : "—");
const dt = (v: unknown) => (typeof v === "string" ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "—");

/** Texto do e-mail: título, tipo e, no status report, os indicadores (sem texto livre). */
function mailBody(m: Pending): string {
  const head = [m.title, "", `${NOTIFICATION_KIND_LABELS[m.kind] ?? m.kind}${m.project ? ` · ${m.project}` : ""}`];
  if (m.kind === "status_report") {
    const r = m.payload as {
      health?: Record<string, string>; declared?: { level: string } | null;
      progress?: Record<string, unknown>; milestones?: { code: string; name: string; plannedFinish: string | null; forecastFinish: string | null }[];
      risks?: { open: number; critical: number }; issues?: { open: number; critical: number; criticalOverdue: number };
    };
    const h = r.health ?? {};
    const lv = (k: string) => LEVEL[h[k] ?? "n_a"] ?? h[k];
    head.push(
      "",
      `Saúde geral: ${lv("overall")} (prazo ${lv("schedule")}, custo ${lv("cost")}, sprint ${lv("sprint")}, riscos ${lv("risks")}, issues ${lv("issues")})`,
      ...(r.declared ? [`Saúde declarada: ${LEVEL[r.declared.level] ?? r.declared.level}`] : []),
      `SPI ${num(r.progress?.spi)} · CPI ${num(r.progress?.cpi)} · valor agregado ${num(r.progress?.percentEarned, 1)}%`,
      `Término planejado ${dt(r.progress?.plannedFinish)} · previsto ${dt(r.progress?.forecastFinish)}`,
      `Riscos abertos ${r.risks?.open ?? 0} (críticos ${r.risks?.critical ?? 0}) · issues abertas ${r.issues?.open ?? 0} (críticas ${r.issues?.critical ?? 0}, vencidas ${r.issues?.criticalOverdue ?? 0})`,
      ...(r.milestones?.length ? ["", "Marcos:", ...r.milestones.map((x) => `  ${x.code} ${x.name}: planejado ${dt(x.plannedFinish)}, previsto ${dt(x.forecastFinish)}`)] : []),
    );
  }
  return [...head, "", "Abra o Sprezza para ver os detalhes."].join("\n");
}

/** Espera antes da próxima tentativa: 1, 2, 4, 8 minutos… */
const backoffMinutes = (attempts: number) => 2 ** Math.max(0, attempts - 1);

export interface DrainOptions {
  orgIds?: string[];
  /** Só nos testes: o "agora" para a espera entre tentativas. */
  now?: string;
}

/** Envia os e-mails pendentes de cada organização com SMTP. */
export async function drainMailQueue(db: Db, opts: DrainOptions = {}): Promise<{ sent: number; failed: number }> {
  const orgs = await db.execute<{ id: string } & Record<string, unknown>>(sql`select sweep_org_ids() as id`);
  const only = opts.orgIds ? new Set(opts.orgIds) : null;
  const now = opts.now ?? new Date().toISOString();
  let sent = 0;
  let failed = 0;
  for (const { id: orgId } of orgs.rows) {
    if (only && !only.has(orgId)) continue;
    const batch = await withTx(db, { orgId }, async (tx) => {
      const cfg = await loadSmtp(tx);
      if (!cfg) return null;
      const r = await tx.execute<Pending & Record<string, unknown>>(
        sql`select n.id, n.kind, n.title, n.payload, n.attempts, pe.email, p.name as project
            from notification n
            join app_user u on u.id = n.user_id join person pe on pe.id = u.person_id
            left join project p on p.id = n.project_id
            where n.channel = 'email' and n.sent_at is null and n.attempts < ${MAIL_MAX_ATTEMPTS}
              and u.active and u.archived_at is null
              and (n.next_attempt_at is null or n.next_attempt_at <= ${now}::timestamptz)
            order by n.created_at limit 50`,
      );
      return { cfg, rows: r.rows };
    });
    if (!batch?.rows.length) continue;
    const t = transport(batch.cfg);
    for (const m of batch.rows) {
      let error: string | null = null;
      try {
        await t.sendMail({
          from: batch.cfg.from_address,
          to: m.email,
          subject: `Sprezza: ${m.title}`,
          text: mailBody(m),
        });
        sent++;
      } catch (e) {
        error = (e as Error).message.slice(0, 500);
        failed++;
      }
      await withTx(db, { orgId }, (tx) =>
        tx.execute(
          error === null
            ? sql`update notification set sent_at = now(), attempts = attempts + 1, last_error = null where id = ${m.id}`
            : sql`update notification set attempts = attempts + 1, last_error = ${error},
                    next_attempt_at = ${now}::timestamptz + make_interval(mins => ${backoffMinutes(m.attempts + 1)})
                  where id = ${m.id}`,
        ),
      );
    }
    t.close();
  }
  return { sent, failed };
}

/** Agenda a fila de e-mail a cada minuto. */
export function scheduleMailQueue(db: Db, log: { error: (o: object, m: string) => void }): () => void {
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    drainMailQueue(db)
      .catch((err: unknown) => log.error({ err }, "Fila de e-mail falhou"))
      .finally(() => (running = false));
  };
  const timer = setInterval(run, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
