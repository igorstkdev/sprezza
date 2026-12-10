// Fatia 10 — notificações da v1 (§9.2), no sistema e por e-mail.
//   - Só recebe quem enxerga o projeto (USR-05) e está ativo.
//   - Quem fez a escrita não é avisado do que ele mesmo fez.
//   - Preferências por tipo e canal; aprovação pendente não desliga (AUT-05).
//   - E-mail só entra na fila quando a organização tem SMTP (decisão do Igor, 10/12/2026).
//   - dedupe_key único por (usuário, canal): varredura repetida não duplica.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_KINDS,
  isApprovalKind,
  type NotificationChannel,
  type NotificationKind,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";

export interface NotifyInput {
  kind: NotificationKind;
  title: string;
  projectId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  payload?: Record<string, unknown>;
  /** Omitido = aviso de evento, único (não deduplica). */
  dedupeKey?: string;
  userIds?: readonly string[];
  personIds?: readonly (string | null | undefined)[];
  /** Padrão true: quem age não é avisado. A varredura não tem quem aja. */
  excludeActor?: boolean;
}

/** Chave para avisos de evento (cada evento é um aviso). */
export const eventKey = (kind: string, entityId: string | null | undefined) => `${kind}:${entityId ?? "-"}:${randomUUID()}`;

/** Usuários ativos destas pessoas. */
async function usersOfPersons(tx: Tx, personIds: readonly string[]): Promise<string[]> {
  if (!personIds.length) return [];
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select id from app_user where person_id in ${sql`(${sql.join(personIds.map((p) => sql`${p}::uuid`), sql`, `)})`}
          and active and archived_at is null`,
  );
  return r.rows.map((x) => x.id);
}

/** USR-05: filtra quem enxerga o projeto (PMO, membro, Leitor com escopo). */
async function visible(tx: Tx, userIds: readonly string[], projectId: string | null | undefined): Promise<string[]> {
  if (!userIds.length) return [];
  const ids = sql.join(userIds.map((u) => sql`${u}::uuid`), sql`, `);
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    projectId
      ? sql`select u.id from app_user u join project p on p.id = ${projectId}
            where u.id in (${ids}) and u.active and u.archived_at is null
              and (u.global_role = 'pmo'
                or exists (select 1 from project_member m where m.project_id = p.id and m.person_id = u.person_id and m.archived_at is null)
                or (u.global_role = 'viewer' and exists (select 1 from viewer_scope v left join program pr on pr.id = p.program_id
                      where v.user_id = u.id and v.archived_at is null
                        and (v.project_id = p.id or v.program_id = p.program_id or v.portfolio_id = pr.portfolio_id))))`
      : sql`select u.id from app_user u where u.id in (${ids}) and u.active and u.archived_at is null`,
  );
  return r.rows.map((x) => x.id);
}

async function hasSmtp(tx: Tx): Promise<boolean> {
  const r = await tx.execute(sql`select 1 from org_smtp where org_id = app_org_id()`);
  return (r.rowCount ?? 0) > 0;
}

/** Grava o aviso para cada destinatário e canal habilitado. Devolve quantos usuários. */
export async function notify(tx: Tx, n: NotifyInput): Promise<number> {
  const fromPersons = await usersOfPersons(tx, [...new Set((n.personIds ?? []).filter((p): p is string => !!p))]);
  let users = [...new Set([...(n.userIds ?? []), ...fromPersons])];
  if (n.excludeActor ?? true) {
    const actor = await tx.execute<{ id: string | null } & Record<string, unknown>>(sql`select app_user_id() as id`);
    users = users.filter((u) => u !== actor.rows[0]!.id);
  }
  users = await visible(tx, users, n.projectId);
  if (!users.length) return 0;

  const channels: NotificationChannel[] = (await hasSmtp(tx)) ? ["in_app", "email"] : ["in_app"];
  const off = new Set<string>();
  if (!isApprovalKind(n.kind)) {
    const prefs = await tx.execute<{ user_id: string; channel: string } & Record<string, unknown>>(
      sql`select user_id, channel::text from notification_pref
          where kind = ${n.kind} and not enabled and user_id in (${sql.join(users.map((u) => sql`${u}::uuid`), sql`, `)})`,
    );
    for (const p of prefs.rows) off.add(`${p.user_id}:${p.channel}`);
  }
  const key = n.dedupeKey ?? eventKey(n.kind, n.entityId);
  for (const userId of users) {
    for (const channel of channels) {
      if (off.has(`${userId}:${channel}`)) continue;
      // A RLS só deixa ler os próprios avisos; a função grava para outro usuário da mesma organização.
      await tx.execute(
        sql`select notification_put(${userId}::uuid, ${n.kind}, ${channel}::notification_channel, ${n.projectId ?? null}::uuid,
                                    ${n.entityType ?? null}, ${n.entityId ?? null}::uuid, ${key}, ${n.title},
                                    ${JSON.stringify(n.payload ?? {})}::jsonb)`,
      );
    }
  }
  return users.length;
}

/** Pessoas com estes papéis no projeto. */
export async function projectRolePersons(tx: Tx, projectId: string, roles: readonly string[]): Promise<string[]> {
  if (!roles.length) return [];
  const r = await tx.execute<{ person_id: string } & Record<string, unknown>>(
    sql`select distinct person_id from project_member
        where project_id = ${projectId} and archived_at is null
          and role::text in (${sql.join(roles.map((x) => sql`${x}`), sql`, `)})`,
  );
  return r.rows.map((x) => x.person_id);
}

/** Gerente (Tradicional/Híbrido) ou Responsável (Simples) do projeto. */
export const projectManagers = (tx: Tx, projectId: string) => projectRolePersons(tx, projectId, ["project_manager", "responsible"]);

/** Usuários PMO ativos da organização. */
export async function pmoUsers(tx: Tx): Promise<string[]> {
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select id from app_user where global_role = 'pmo' and active and archived_at is null`,
  );
  return r.rows.map((x) => x.id);
}

/** "Atribuído a mim" (§9.2): tarefa, ação da Retro, issue e impedimento com dono. */
export async function notifyAssigned(
  tx: Tx,
  a: { projectId: string; entityType: string; entityId: string; personId: string | null | undefined; title: string },
): Promise<void> {
  if (!a.personId) return;
  await notify(tx, {
    kind: "assigned",
    title: a.title,
    projectId: a.projectId,
    entityType: a.entityType,
    entityId: a.entityId,
    personIds: [a.personId],
  });
}

// ------------------------------------------------------------ do usuário

export interface NotificationDto {
  id: string;
  kind: NotificationKind;
  title: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  projectType: string | null;
  entityType: string | null;
  entityId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

export function listMine(db: Db, auth: AuthCtx, f: { unreadOnly?: boolean; limit?: number } = {}) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<NotificationDto & Record<string, unknown>>(
      sql`select n.id, n.kind, n.title, n.project_id as "projectId", p.code as "projectCode", p.name as "projectName",
                 p.type::text as "projectType", n.entity_type as "entityType", n.entity_id as "entityId", n.payload,
                 to_json(n.created_at) #>> '{}' as "createdAt", to_json(n.read_at) #>> '{}' as "readAt"
          from notification n left join project p on p.id = n.project_id
          where n.user_id = ${auth.userId} and n.channel = 'in_app'
            ${f.unreadOnly ? sql`and n.read_at is null` : sql``}
          order by n.created_at desc, n.id desc limit ${Math.min(f.limit ?? 100, 200)}`,
    );
    return { items: r.rows };
  });
}

export function unreadCount(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<{ count: number } & Record<string, unknown>>(
      sql`select count(*)::int as count from notification where user_id = ${auth.userId} and channel = 'in_app' and read_at is null`,
    );
    return { count: r.rows[0]!.count };
  });
}

export function markRead(db: Db, auth: AuthCtx, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute(
      sql`update notification set read_at = coalesce(read_at, now())
          where id = ${id} and user_id = ${auth.userId} and channel = 'in_app'`,
    );
    if (!r.rowCount) throw notFound("Notificação");
    return { ok: true };
  });
}

export function markAllRead(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tx.execute(
      sql`update notification set read_at = now() where user_id = ${auth.userId} and channel = 'in_app' and read_at is null`,
    );
    return { ok: true };
  });
}

// ------------------------------------------------------------ preferências

export interface NotificationPrefDto {
  kind: NotificationKind;
  channel: NotificationChannel;
  enabled: boolean;
  /** AUT-05: aprovação pendente não tem a opção de silenciar. */
  locked: boolean;
}

async function prefsOf(tx: Tx, userId: string): Promise<NotificationPrefDto[]> {
  const r = await tx.execute<{ kind: string; channel: string; enabled: boolean } & Record<string, unknown>>(
    sql`select kind, channel::text, enabled from notification_pref where user_id = ${userId}`,
  );
  const saved = new Map(r.rows.map((p) => [`${p.kind}:${p.channel}`, p.enabled]));
  return NOTIFICATION_KINDS.flatMap((kind) =>
    NOTIFICATION_CHANNELS.map((channel) => {
      const locked = isApprovalKind(kind);
      return { kind, channel, locked, enabled: locked ? true : (saved.get(`${kind}:${channel}`) ?? true) };
    }),
  );
}

export function getPrefs(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), (tx) => prefsOf(tx, auth.userId));
}

export function setPref(db: Db, auth: AuthCtx, input: { kind: NotificationKind; channel: NotificationChannel; enabled: boolean }) {
  if (isApprovalKind(input.kind) && !input.enabled) {
    throw new RuleError(422, "AUT-05", "Notificação de aprovação pendente não pode ser silenciada.", [
      "Os avisos de change request e de gate aguardando aprovação ficam sempre ligados",
    ]);
  }
  return withTx(db, dbCtx(auth), async (tx) => {
    await tx.execute(
      sql`insert into notification_pref (user_id, kind, channel, enabled)
          values (${auth.userId}, ${input.kind}, ${input.channel}, ${input.enabled})
          on conflict (user_id, kind, channel) do update set enabled = excluded.enabled`,
    );
    return prefsOf(tx, auth.userId);
  });
}
