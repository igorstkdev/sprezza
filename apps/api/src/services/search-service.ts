// Busca global (pedido do Igor, 14/12/2026, no estilo do Quote): projetos, tarefas,
// itens de backlog, riscos e issues, documentos, cartões de quadro e pessoas.
// Só devolve o que a pessoa já pode ver (USR-05, GRP-01, OPS-07): a busca não abre acesso.
import { sql, type SQL } from "drizzle-orm";
import { withTx, type Db } from "../db/client.js";
import { dbCtx, isGroupPmo, isPmo, type AuthCtx } from "../lib/auth-context.js";
import { ofCompany, visibleTo } from "./project-service.js";

export type SearchKind = "project" | "task" | "backlog" | "risk" | "issue" | "document" | "card" | "board" | "person";

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  /** Código, projeto ou quadro, para situar o resultado. */
  context: string | null;
  /** Rota da tela que abre o resultado. */
  href: string;
  /** Tipo do projeto (cor do chip). */
  projectType: string | null;
}

const PER_KIND = 6;

/** Sem acento e minúsculo dos dois lados: "gestao" acha "Gestão". */
const norm = (col: SQL) => sql`translate(lower(${col}), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;

function normalize(q: string): string {
  return q
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[%_\\]/g, (c) => `\\${c}`);
}

export function search(db: Db, auth: AuthCtx, q: string): Promise<SearchHit[]> {
  const term = normalize(q.trim());
  if (term.length < 2) return Promise.resolve([]);
  const like = `%${term}%`;
  const m = (col: SQL) => sql`${norm(col)} like ${like}`;
  const boardSeen = isPmo(auth)
    ? isGroupPmo(auth)
      ? sql`true`
      : sql`(b.company_id = ${auth.companyScope!} or exists (select 1 from project p where p.id = b.project_id and ${ofCompany(auth.companyScope!)}))`
    : sql`false`;
  const boardMember = sql`exists (select 1 from ops_board_member bm where bm.board_id = b.id and bm.person_id = ${auth.personId} and bm.archived_at is null)`;

  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<SearchHit & Record<string, unknown>>(sql`
      (select 'project' as kind, p.id, p.name as title, p.code as context, '/projetos/' || p.id as href, p.type::text as "projectType"
         from project p where p.archived_at is null and ${visibleTo(auth)} and (${m(sql`p.name`)} or ${m(sql`p.code`)})
         order by p.status = 'active' desc, p.code limit ${PER_KIND})
      union all
      (select 'task', t.id, t.name, p.code || ' · ' || t.code, '/projetos/' || p.id, p.type::text
         from task t join project p on p.id = t.project_id
         where t.archived_at is null and p.archived_at is null and ${visibleTo(auth)} and (${m(sql`t.name`)} or ${m(sql`t.code`)})
         order by t.status in ('completed', 'cancelled'), t.name limit ${PER_KIND})
      union all
      (select 'backlog', i.id, i.title, p.code || ' · ' || i.code, '/projetos/' || p.id, p.type::text
         from backlog_item i join agile_scope a on a.id = i.agile_scope_id join project p on p.id = a.project_id
         where i.archived_at is null and p.archived_at is null and ${visibleTo(auth)} and (${m(sql`i.title`)} or ${m(sql`i.code`)})
         order by i.status in ('done', 'discarded'), i.title limit ${PER_KIND})
      union all
      (select 'risk', k.id, k.title, p.code || ' · ' || k.code, '/projetos/' || p.id, p.type::text
         from risk k join project p on p.id = k.project_id
         where k.archived_at is null and p.archived_at is null and ${visibleTo(auth)} and (${m(sql`k.title`)} or ${m(sql`k.code`)})
         order by k.title limit ${PER_KIND})
      union all
      (select 'issue', x.id, x.title, p.code || ' · ' || x.code, '/projetos/' || p.id, p.type::text
         from issue x join project p on p.id = x.project_id
         where x.archived_at is null and p.archived_at is null and ${visibleTo(auth)} and (${m(sql`x.title`)} or ${m(sql`x.code`)})
         order by x.status = 'open' desc, x.title limit ${PER_KIND})
      union all
      (select 'document', d.id, d.title, p.code || coalesce(' · ' || nullif(d.folder, ''), ''), '/projetos/' || p.id, p.type::text
         from document d join project p on p.id = d.project_id
         where d.archived_at is null and p.archived_at is null and ${visibleTo(auth)} and ${m(sql`d.title`)}
         order by d.title limit ${PER_KIND})
      union all
      (select 'board', b.id, b.name, null, '/quadros/' || b.id, 'ops'
         from ops_board b where b.archived_at is null and (${boardSeen} or ${boardMember}) and ${m(sql`b.name`)}
         order by b.name limit ${PER_KIND})
      union all
      (select 'card', c.id, c.title, b.name, '/quadros/' || b.id, 'ops'
         from ops_card c join ops_board b on b.id = c.board_id
         where c.archived_at is null and b.archived_at is null and (${boardSeen} or ${boardMember}) and ${m(sql`c.title`)}
         order by c.title limit ${PER_KIND})
      union all
      (select 'person', pe.id, pe.name, coalesce(pe.job_title, pe.department), '/pessoas/' || pe.id, null
         from person pe where pe.archived_at is null and (${m(sql`pe.name`)} or ${m(sql`pe.email`)})
         order by pe.name limit ${PER_KIND})
    `);
    return r.rows;
  });
}
