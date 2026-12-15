// Alertas (modelo de dados: tabela `alert`). Um só aberto por
// (rule_code, entity_id); resolve quando a condição some. O painel completo
// (reconhecer, donos, saúde) vem na fatia 9.
import { sql, type SQL } from "drizzle-orm";
import { can, type AlertSeverity } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { ofCompany } from "./project-service.js";
import { isGroupPmo, isPmo, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { notify, projectManagers } from "./notification-service.js";

export interface AlertDto {
  id: string;
  ruleCode: string;
  severity: AlertSeverity;
  title: string;
  entityType: string;
  entityId: string;
  projectId: string | null;
  ownerPersonId: string | null;
  openedAt: string;
  resolvedAt: string | null;
  /** Fatia 9a (§8.2): reconhecido não some; fica até a condição sumir. */
  acknowledgedAt: string | null;
  acknowledgedByName: string | null;
  ownerName: string | null;
  projectCode: string | null;
  projectName: string | null;
  projectType: string | null;
}

export interface AlertCondition {
  ruleCode: string;
  severity: AlertSeverity;
  title: string;
  entityType: string;
  entityId: string;
  projectId?: string | null;
  /** Dono do alerta (§8.2). */
  ownerPersonId?: string | null;
}

/**
 * Abre o alerta, ou atualiza o título do que já está aberto. Devolve true
 * quando abriu agora. Fatia 10: abrir avisa o dono (SIM-03: "tarefa vencida",
 * também ao gestor do projeto; os demais: "alerta aberto para mim").
 */
export async function raiseAlert(tx: Tx, a: AlertCondition): Promise<boolean> {
  const open = await tx.execute<{ id: string; title: string; severity: string; owner: string | null } & Record<string, unknown>>(
    sql`select id, title, severity::text, owner_person_id as owner from alert
        where rule_code = ${a.ruleCode} and entity_id = ${a.entityId}
          and resolved_at is null and archived_at is null
        for update`,
  );
  const cur = open.rows[0];
  const owner = a.ownerPersonId ?? null;
  if (cur) {
    if (cur.title !== a.title || cur.severity !== a.severity || cur.owner !== owner) {
      await tx.execute(
        sql`update alert set title = ${a.title}, severity = ${a.severity}, owner_person_id = ${owner} where id = ${cur.id}`,
      );
    }
    return false;
  }
  const ins = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`insert into alert (rule_code, severity, title, entity_type, entity_id, project_id, owner_person_id)
        values (${a.ruleCode}, ${a.severity}, ${a.title}, ${a.entityType}, ${a.entityId}, ${a.projectId ?? null}, ${owner})
        returning id`,
  );
  const overdue = a.ruleCode === "SIM-03";
  await notify(tx, {
    kind: overdue ? "overdue" : "alert_opened",
    title: a.title,
    projectId: a.projectId ?? null,
    entityType: a.entityType,
    entityId: a.entityId,
    dedupeKey: `alert:${ins.rows[0]!.id}`,
    payload: { ruleCode: a.ruleCode, alertId: ins.rows[0]!.id },
    personIds: [owner, ...(overdue && a.projectId ? await projectManagers(tx, a.projectId) : [])],
    excludeActor: false,
  });
  return true;
}

/** A condição sumiu: fecha o alerta aberto, se houver. */
export async function resolveAlert(tx: Tx, ruleCode: string, entityId: string): Promise<void> {
  await tx.execute(
    sql`update alert set resolved_at = now()
        where rule_code = ${ruleCode} and entity_id = ${entityId}
          and resolved_at is null and archived_at is null`,
  );
}

/**
 * PMO vê todos; Gestor, os ligados aos projetos em que é Gerente/Responsável;
 * qualquer perfil vê os alertas de que é dono (SIM-03: o responsável da tarefa).
 */
export function listAlerts(db: Db, auth: AuthCtx, f: { openOnly?: boolean } = {}): Promise<AlertDto[]> {
  const where: SQL[] = [sql`a.archived_at is null`];
  if (f.openOnly) where.push(sql`a.resolved_at is null`);
  const own = sql`a.owner_person_id = ${auth.personId}`;
  const mine = sql`select m.project_id from project_member m
      where m.person_id = ${auth.personId} and m.role in ('project_manager', 'responsible') and m.archived_at is null`;
  if (!can(auth.role, "viewAlerts")) {
    // SIM-03 (decisão do Igor, 04/12/2026): o Responsável do projeto também vê, seja qual for o perfil.
    where.push(sql`(${own} or (a.rule_code = 'SIM-03' and a.project_id in (${mine})))`);
  } else if (isPmo(auth) && !isGroupPmo(auth)) {
    // GRP-01: o PMO de empresa vê os alertas dos projetos e das pessoas da empresa dele.
    const cid = auth.companyScope!;
    where.push(sql`(${own} or a.project_id in (select p.id from project p where ${ofCompany(cid)})
      or (a.entity_type = 'person' and a.entity_id in (select pe.id from person pe where pe.company_id = ${cid})))`);
  } else if (!isPmo(auth)) {
    where.push(sql`(${own} or a.project_id in (${mine}) or (a.entity_type = 'person' and a.entity_id in (
      select x.person_id from project_member x where x.archived_at is null and x.project_id in (${mine}))))`);
  }
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<AlertDto & Record<string, unknown>>(
      sql`select a.id, a.rule_code as "ruleCode", a.severity, a.title, a.entity_type as "entityType",
            a.entity_id as "entityId", a.project_id as "projectId", a.owner_person_id as "ownerPersonId",
            a.opened_at::text as "openedAt", a.resolved_at::text as "resolvedAt",
            a.acknowledged_at::text as "acknowledgedAt",
            (select pe.name from app_user u join person pe on pe.id = u.person_id where u.id = a.acknowledged_by) as "acknowledgedByName",
            (select name from person where id = a.owner_person_id) as "ownerName",
            p.code as "projectCode", p.name as "projectName", p.type::text as "projectType"
          from alert a left join project p on p.id = a.project_id where ${sql.join(where, sql` and `)}
          order by a.resolved_at is not null, a.opened_at desc`,
    );
    return r.rows;
  });
}

/**
 * §8.2: reconhecer não fecha o alerta. Reconhecem o dono, o Gerente/Responsável
 * do projeto do alerta e o PMO (plano aprovado da 9a). O primeiro reconhecimento vale.
 */
export function acknowledgeAlert(db: Db, auth: AuthCtx, id: string): Promise<AlertDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<{ owner: string | null; projectId: string | null; resolved: boolean; manages: boolean } & Record<string, unknown>>(
      sql`select a.owner_person_id as owner, a.project_id as "projectId", a.resolved_at is not null as resolved,
            exists (select 1 from project_member m where m.project_id = a.project_id and m.person_id = ${auth.personId}
                      and m.role in ('project_manager', 'responsible') and m.archived_at is null) as manages
          from alert a where a.id = ${id} and a.archived_at is null for update`,
    );
    const a = r.rows[0];
    if (!a) throw notFound("Alerta");
    const pmoOk = isGroupPmo(auth) || (isPmo(auth) && !!a.projectId &&
      !!(await tx.execute(sql`select 1 from project p where p.id = ${a.projectId} and ${ofCompany(auth.companyScope!)}`)).rowCount);
    const allowed = pmoOk || a.owner === auth.personId || (auth.role !== "viewer" && a.manages);
    if (!allowed) {
      throw new RuleError(403, "NUC-01", "Só o dono do alerta, o Gerente/Responsável do projeto ou o PMO reconhece.", [
        "Ser dono do alerta, Gerente/Responsável do projeto ou PMO",
      ]);
    }
    if (a.resolved) {
      throw new RuleError(422, "VALIDATION", "Este alerta já foi resolvido.", ["Alerta aberto"]);
    }
    await tx.execute(
      sql`update alert set acknowledged_by = ${auth.userId}, acknowledged_at = now()
          where id = ${id} and acknowledged_at is null`,
    );
    const out = await tx.execute<AlertDto & Record<string, unknown>>(
      sql`select a.id, a.rule_code as "ruleCode", a.severity, a.title, a.entity_type as "entityType",
            a.entity_id as "entityId", a.project_id as "projectId", a.owner_person_id as "ownerPersonId",
            a.opened_at::text as "openedAt", a.resolved_at::text as "resolvedAt", a.acknowledged_at::text as "acknowledgedAt",
            (select pe.name from app_user u join person pe on pe.id = u.person_id where u.id = a.acknowledged_by) as "acknowledgedByName",
            (select name from person where id = a.owner_person_id) as "ownerName",
            p.code as "projectCode", p.name as "projectName", p.type::text as "projectType"
          from alert a left join project p on p.id = a.project_id where a.id = ${id}`,
    );
    return out.rows[0]!;
  });
}
