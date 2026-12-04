// Importação de planilha no Projeto Simples (§6.1, §11.4): colar ou subir
// .xlsx/.csv, mapear as colunas e criar as tarefas.
//
// Dois passos: `preview` lê o arquivo e devolve cabeçalhos e linhas (texto);
// `importTasks` recebe as linhas e o mapeamento coluna → campo, valida tudo e
// grava numa só transação. Uma linha com problema recusa a importação inteira,
// com a lista "Linha N: o que falta" (a linha 1 é o cabeçalho).
//
// Escolhas de implementação (para revisão): responsável casado pelo nome ou
// e-mail da Pessoa; status pelo nome configurado; "Depois de" aceita códigos
// ou nomes separados por ";" ou ",", da própria planilha ou já existentes no
// projeto; o código da planilha serve só para essas referências (o sistema
// numera as tarefas).
import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import type { ImportInput, TaskStatus } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { rankAfter } from "../lib/rank.js";
import { assertResponsible } from "./project-service.js";
import { afterWrite, enforceDependencies, SIM01_MISSING, writable } from "./task-service.js";
import { orgToday } from "./simple-rules-service.js";

export interface Sheet {
  headers: string[];
  rows: string[][];
}

// ---------------------------------------------------------------- leitura

/** CSV com ";" ou "," (ou TAB do Excel colado), aspas e quebra de linha dentro de aspas. */
export function parseDelimited(text: string): string[][] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const first = clean.split(/\r?\n/, 1)[0] ?? "";
  const delim = first.includes("\t")
    ? "\t"
    : (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0)
      ? ";"
      : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    if ("error" in v) return "";
  }
  return String(v);
}

async function readXlsx(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new RuleError(422, "VALIDATION", "Não foi possível ler a planilha.", ["Arquivo .xlsx válido"]);
  }
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const out: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(cellText(row.getCell(c).value));
    out.push(cells);
  });
  return out;
}

function toSheet(raw: string[][]): Sheet {
  const trimmed = raw.map((r) => r.map((c) => c.trim()));
  const nonEmpty = trimmed.filter((r) => r.some((c) => c !== ""));
  const [head, ...rest] = nonEmpty;
  if (!head) throw new RuleError(422, "VALIDATION", "A planilha está vazia.", ["Linha de cabeçalho e ao menos uma tarefa"]);
  let width = head.length;
  while (width > 0 && head[width - 1] === "" && rest.every((r) => (r[width - 1] ?? "") === "")) width--;
  const fit = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? "");
  return { headers: fit(head), rows: rest.map(fit) };
}

export async function previewSheet(input: { text?: string | undefined; fileName?: string | undefined; fileBase64?: string | undefined }): Promise<Sheet> {
  if (input.text !== undefined) return toSheet(parseDelimited(input.text));
  const buf = Buffer.from(input.fileBase64 ?? "", "base64");
  const name = (input.fileName ?? "").toLowerCase();
  if (name.endsWith(".xlsx")) return toSheet(await readXlsx(buf));
  if (name.endsWith(".csv") || name.endsWith(".txt")) return toSheet(parseDelimited(buf.toString("utf8")));
  throw new RuleError(422, "VALIDATION", "Formato de arquivo não aceito.", ["Arquivo .xlsx ou .csv"]);
}

export function preview(
  db: Db,
  auth: AuthCtx,
  projectId: string,
  input: { text?: string | undefined; fileName?: string | undefined; fileBase64?: string | undefined },
) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertResponsible(tx, auth, projectId);
    return previewSheet(input);
  });
}

// ---------------------------------------------------------------- valores

/** "2027-03-01", "01/03/2027", "1/3/27" ou número de série do Excel. */
export function parseDate(v: string): string | null {
  const s = v.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s))) {
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (y < 100) y += 2000;
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Série do Excel: dias desde 30/12/1899.
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000).toISOString().slice(0, 10);
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** "50", "50%", "50,5", "0,5" (fração) → 0–100. */
export function parsePercent(v: string): number | null {
  const s = v.trim().replace("%", "").replace(",", ".").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  const pct = !v.includes("%") && n > 0 && n < 1 ? n * 100 : n;
  return pct >= 0 && pct <= 100 ? pct : null;
}

const norm = (s: string) => s.trim().toLocaleLowerCase("pt-BR");

// ---------------------------------------------------------------- importação

interface Planned {
  line: number;
  ref: string;
  name: string;
  responsibleId: string | null;
  start: string | null;
  finish: string | null;
  status: { id: string; category: TaskStatus };
  percent: number | null;
  group: string | null;
  notes: string | null;
  after: string[];
}

export function importTasks(db: Db, auth: AuthCtx, projectId: string, input: ImportInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertResponsible(tx, auth, projectId);
    await writable(tx, auth, projectId);
    const { planned, errors, hasSim01 } = await plan(tx, projectId, input);
    if (errors.length) {
      throw new RuleError(
        422,
        hasSim01 ? "SIM-01" : "VALIDATION",
        "A planilha tem linhas com problema. Nada foi importado.",
        errors,
      );
    }
    return write(tx, projectId, planned);
  });
}

async function plan(tx: Tx, projectId: string, input: ImportInput) {
  const m = input.mapping;
  const col = (row: string[], f: keyof typeof m) => (m[f] === undefined ? "" : (row[m[f]!] ?? "").trim());

  const people = await tx.execute<{ id: string; name: string; email: string } & Record<string, unknown>>(
    sql`select id, name, email from person where archived_at is null and active`,
  );
  const statuses = await tx.execute<{ id: string; name: string; category: TaskStatus; is_default: boolean } & Record<string, unknown>>(
    sql`select id, name, category, is_default from simple_task_status where archived_at is null`,
  );
  const defaultStatus = statuses.rows.find((s) => s.is_default) ?? statuses.rows[0]!;

  const errors: string[] = [];
  let hasSim01 = false;
  const planned: Planned[] = [];
  input.rows.forEach((row, i) => {
    const line = i + 2;
    if (row.every((c) => c.trim() === "")) return;
    const err = (msg: string) => errors.push(`Linha ${line}: ${msg}`);
    const name = col(row, "name");
    if (!name) err("Nome da tarefa");

    let responsibleId: string | null = null;
    const resp = col(row, "responsible");
    if (resp) {
      const hits = people.rows.filter((p) => norm(p.name) === norm(resp) || norm(p.email) === norm(resp));
      if (hits.length === 1) responsibleId = hits[0]!.id;
      else if (hits.length > 1) err(`Responsável "${resp}" corresponde a mais de uma pessoa (use o e-mail)`);
      else err(`Responsável "${resp}" cadastrado em Pessoas`);
    }

    const dateOf = (f: "start" | "finish", label: string) => {
      const raw = col(row, f);
      if (!raw) return null;
      const d = parseDate(raw);
      if (!d) err(`Data válida em ${label} (recebido "${raw}")`);
      return d;
    };
    const start = dateOf("start", "Início");
    const finish = dateOf("finish", "Término");
    if (start && finish && finish < start) {
      hasSim01 = true;
      err(SIM01_MISSING);
    }

    let status = defaultStatus;
    const st = col(row, "status");
    if (st) {
      const hit = statuses.rows.find((s) => norm(s.name) === norm(st));
      if (hit) status = hit;
      else err(`Status "${st}" entre os configurados (${statuses.rows.map((s) => s.name).join(", ")})`);
    }

    let percent: number | null = null;
    const pc = col(row, "percent");
    if (pc) {
      percent = parsePercent(pc);
      if (percent === null) err(`% entre 0 e 100 (recebido "${pc}")`);
    }

    const after = col(row, "after")
      .split(/[;,]/)
      .map((x) => x.trim())
      .filter(Boolean);
    planned.push({
      line,
      ref: col(row, "code"),
      name,
      responsibleId,
      start,
      finish,
      status: { id: status.id, category: status.category },
      percent,
      group: col(row, "group") || null,
      notes: col(row, "notes") || null,
      after,
    });
  });

  // "Depois de": código da planilha, nome na planilha, ou tarefa já existente no projeto.
  const existing = await tx.execute<{ id: string; code: string; name: string } & Record<string, unknown>>(
    sql`select id, code, name from task where project_id = ${projectId} and archived_at is null`,
  );
  for (const p of planned) {
    for (const ref of p.after) {
      const inSheet =
        planned.find((q) => q.ref && q.ref === ref) ?? planned.find((q) => norm(q.name) === norm(ref));
      const inProject = existing.rows.find((t) => norm(t.name) === norm(ref));
      if (inSheet === p) errors.push(`Linha ${p.line}: Tarefa não pode vir depois de si mesma`);
      else if (!inSheet && !inProject) errors.push(`Linha ${p.line}: Antecessora "${ref}" na planilha ou no projeto`);
    }
  }
  return { planned, errors, hasSim01 };
}

async function write(tx: Tx, projectId: string, planned: Planned[]) {
  const base = await tx.execute<{ rank: string | null; code: number } & Record<string, unknown>>(
    sql`select max(rank) filter (where archived_at is null) as rank,
               coalesce(max(code::int) filter (where code ~ '^[0-9]{1,9}$'), 0)::int as code
        from task where project_id = ${projectId}`,
  );
  let rank = base.rows[0]?.rank ?? null;
  let code = base.rows[0]?.code ?? 0;
  const ids = new Map<Planned, string>();
  for (const p of planned) {
    rank = rankAfter(rank);
    code++;
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into task (project_id, code, name, group_name, responsible_person_id, planned_start, planned_finish,
                            status, simple_status_id, percent_complete, notes, rank)
          values (${projectId}, ${String(code)}, ${p.name}, ${p.group}, ${p.responsibleId}, ${p.start}, ${p.finish},
                  ${p.status.category}, ${p.status.id}, ${p.percent}, ${p.notes}, ${rank})
          returning id`,
    );
    ids.set(p, r.rows[0]!.id);
  }
  const existing = await tx.execute<{ id: string; name: string } & Record<string, unknown>>(
    sql`select id, name from task where project_id = ${projectId} and archived_at is null`,
  );
  const deps: { p: string; s: string }[] = [];
  for (const p of planned) {
    for (const ref of p.after) {
      const inSheet =
        planned.find((q) => q.ref && q.ref === ref) ?? planned.find((q) => norm(q.name) === norm(ref));
      const pred = inSheet ? ids.get(inSheet)! : existing.rows.find((t) => norm(t.name) === norm(ref))!.id;
      deps.push({ p: pred, s: ids.get(p)! });
    }
  }
  for (const d of deps) {
    await tx.execute(
      sql`insert into task_dependency (predecessor_id, successor_id, type, lag_days)
          select ${d.p}, ${d.s}, 'fs', 0
          where not exists (select 1 from task_dependency
                             where predecessor_id = ${d.p} and successor_id = ${d.s} and archived_at is null)`,
    );
  }
  // SIM-02: ciclo dentro da planilha é recusado (a transação toda volta).
  const cycle = await tx.execute<{ name: string } & Record<string, unknown>>(
    sql`with recursive walk(start_id, id) as (
          select d.predecessor_id, d.successor_id from task_dependency d
            join task t on t.id = d.successor_id
           where t.project_id = ${projectId} and d.archived_at is null
          union
          select w.start_id, d.successor_id from walk w
            join task_dependency d on d.predecessor_id = w.id and d.archived_at is null
        )
        select t.name from walk w join task t on t.id = w.start_id where w.start_id = w.id limit 1`,
  );
  if (cycle.rows[0]) {
    throw new RuleError(422, "SIM-02", "As dependências da planilha formam um ciclo. Nada foi importado.", [
      `Dependência sem ciclo (envolve "${cycle.rows[0].name}")`,
    ]);
  }
  const created = [...ids.values()];
  const moved = await enforceDependencies(tx, projectId, created);
  await afterWrite(tx, projectId, [...new Set([...created, ...moved])], await orgToday(tx));
  return { created: created.length, adjusted: moved.length };
}
