// Projeto Tradicional — acesso, TAP e gate G1 (docs/spec/04-projeto-tradicional.md §4.1, §4.2).
//   TRD-01 Planejamento só abre com TAP completo e aprovado pelo patrocinador.
//
// Decisões do Igor (04/12/2026):
//   - Só o usuário da Pessoa patrocinadora aprova o TAP; Gerente e PMO editam o
//     rascunho; aprovado, o TAP fica somente leitura.
//   - G1 é uma ação explícita ("Avançar para Planejamento") do Gerente ou do PMO.
//   - Na Iniciação só o TAP é editável (EAP e cronograma: schedule-service).
//   - EAP, dicionário, tarefas e dependências: PMO e Gerente do projeto editam.
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - O patrocinador aprova seja qual for o perfil global (inclusive Leitor):
//     aprovar o TAP é ação do papel no projeto.
//   - "Partes interessadas principais" ganhou a coluna charter.key_stakeholders.
import { approveGate } from "./gate-service.js";
import { sql } from "drizzle-orm";
import { CORRECTION_REASON_MIN, type CharterInput, type ProjectPhase, type RequiredRolesInput } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { brDate } from "../lib/format.js";
import { evaluateOverload } from "./allocation-service.js";
import { passG3, passG4 } from "./closing-service.js";
import {
  addRequiredRoles,
  assertActivePerson,
  assertDistinctRoles,
  assertVisible,
  getProject,
  projectAccess,
} from "./project-service.js";

// ---------------------------------------------------------------- acesso

export interface TradAccess {
  id: string;
  type: string;
  status: string;
  phase: ProjectPhase | null;
  startDate: string | null;
  sponsorPersonId: string | null;
  sponsorName: string | null;
  managerPersonId: string | null;
  managerName: string | null;
  visible: boolean;
  /** Gerente do projeto (papel project_manager). */
  isManager: boolean;
}

/** Projeto Tradicional visível (404 se não existe na org; 403 USR-05 se não vê). */
export async function tradReadable(tx: Tx, auth: AuthCtx, projectId: string, lock = false): Promise<TradAccess> {
  const a = await projectAccess(tx, auth, projectId);
  assertVisible(a);
  if (a.type !== "traditional" && a.type !== "hybrid") {
    throw new RuleError(422, "VALIDATION", "Esta tela é do projeto Tradicional.", ["Projeto do tipo Tradicional"]);
  }
  const r = await tx.execute<Omit<TradAccess, "visible"> & Record<string, unknown>>(
    sql`select p.id, p.type::text as type, p.status::text as status, p.phase::text as phase,
          p.start_date::text as "startDate",
          p.sponsor_person_id as "sponsorPersonId", sp.name as "sponsorName",
          p.manager_person_id as "managerPersonId", mp.name as "managerName",
          exists (select 1 from project_member m where m.project_id = p.id and m.person_id = ${auth.personId}
                    and m.role = 'project_manager' and m.archived_at is null) as "isManager"
        from project p
        left join person sp on sp.id = p.sponsor_person_id
        left join person mp on mp.id = p.manager_person_id
        where p.id = ${projectId} ${lock ? sql`for update of p` : sql``}`,
  );
  return { ...r.rows[0]!, visible: true };
}

/** Escrita de planejamento: PMO ou Gerente do projeto (Leitor nunca). */
export async function tradEditable(tx: Tx, auth: AuthCtx, projectId: string, what: string, lock = false): Promise<TradAccess> {
  const a = await tradReadable(tx, auth, projectId, lock);
  if (auth.role === "pmo" || (auth.role !== "viewer" && a.isManager)) return a;
  throw new RuleError(403, "NUC-01", `Só o PMO ou o Gerente do projeto ${what}.`, ["Ser o Gerente do projeto"]);
}

/**
 * Decisão do Igor (07/12/2026): projeto encerrado (G4) é somente leitura na
 * governança (riscos, issues, lições, RACI). Ajuste posterior só por correção de registro.
 */
export function assertNotClosed(a: TradAccess): void {
  if (a.status === "closed") {
    throw new RuleError(422, "VALIDATION", "Projeto encerrado é somente leitura.", [
      "Projeto ativo (situação atual: Encerrado); ajustes só por correção de registro do PMO",
    ]);
  }
}

// ---------------------------------------------------------------- TAP

export interface CharterDto {
  projectId: string;
  objective: string | null;
  justification: string | null;
  macroScope: string | null;
  outOfScope: string | null;
  assumptions: string | null;
  constraints: string | null;
  keyMilestones: { name: string; date: string }[];
  estimatedBudget: string | null;
  keyStakeholders: string | null;
  successCriteria: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  sponsorPersonId: string | null;
  sponsorName: string | null;
  managerPersonId: string | null;
  managerName: string | null;
  phase: ProjectPhase | null;
  /** O que falta para o TAP ficar completo (sem contar a aprovação). */
  missing: string[];
  /** O usuário atual é o patrocinador e pode aprovar. */
  canApprove: boolean;
  /** O usuário atual edita o rascunho. */
  canEdit: boolean;
}

/** Campos de texto obrigatórios do TAP (§4.2) e seus rótulos. */
const TEXT_FIELDS: ["objective" | "justification" | "macroScope" | "outOfScope" | "assumptions" | "constraints", string][] = [
  ["objective", "Objetivo"],
  ["justification", "Justificativa"],
  ["macroScope", "Escopo macro"],
  ["outOfScope", "Fora do escopo"],
  ["assumptions", "Premissas"],
  ["constraints", "Restrições"],
];

export const APPROVAL_MISSING = "Aprovação do patrocinador";

const EMPTY_CHARTER = {
  objective: null, justification: null, macroScope: null, outOfScope: null, assumptions: null, constraints: null,
  keyMilestones: [], estimatedBudget: null, keyStakeholders: null, successCriteria: null, approvedAt: null,
  approvedByName: null,
};

/** TRD-01: o que falta para o TAP ficar completo, na ordem da §4.2. */
export function charterMissing(c: Omit<CharterDto, "missing" | "canApprove" | "canEdit">): string[] {
  const out: string[] = [];
  const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  for (const [k, label] of TEXT_FIELDS.slice(0, 2)) if (!filled(c[k])) out.push(label);
  if (!c.sponsorPersonId) out.push("Patrocinador");
  if (!c.managerPersonId) out.push("Gerente do projeto");
  for (const [k, label] of TEXT_FIELDS.slice(2)) if (!filled(c[k])) out.push(label);
  if (!c.keyMilestones?.length) out.push("Marcos principais");
  if (c.estimatedBudget === null || c.estimatedBudget === undefined) out.push("Orçamento estimado");
  if (!filled(c.keyStakeholders)) out.push("Partes interessadas principais");
  if (!filled(c.successCriteria)) out.push("Critérios de sucesso");
  return out;
}

async function loadCharter(tx: Tx, auth: AuthCtx, a: TradAccess, lock = false): Promise<CharterDto> {
  // Projetos antigos podem não ter TAP. Só a escrita (lock = true) o cria;
  // a leitura devolve o TAP vazio sem gravar nada.
  if (lock) {
    await tx.execute(sql`insert into charter (project_id) values (${a.id}) on conflict (project_id) do nothing`);
  }
  const r = await tx.execute<Record<string, unknown>>(
    sql`select c.objective, c.justification, c.macro_scope as "macroScope", c.out_of_scope as "outOfScope",
          c.assumptions, c.constraints, c.key_milestones as "keyMilestones",
          c.estimated_budget::text as "estimatedBudget", c.key_stakeholders as "keyStakeholders",
          c.success_criteria as "successCriteria", to_json(c.approved_at) #>> '{}' as "approvedAt", ap.name as "approvedByName"
        from charter c
        left join app_user u on u.id = c.approved_by
        left join person ap on ap.id = u.person_id
        where c.project_id = ${a.id} ${lock ? sql`for update of c` : sql``}`,
  );
  const base = {
    ...((r.rows[0] ?? EMPTY_CHARTER) as Omit<CharterDto, "projectId" | "missing" | "canApprove" | "canEdit" | "phase" | "sponsorPersonId" | "sponsorName" | "managerPersonId" | "managerName">),
    projectId: a.id,
    phase: a.phase,
    sponsorPersonId: a.sponsorPersonId,
    sponsorName: a.sponsorName,
    managerPersonId: a.managerPersonId,
    managerName: a.managerName,
  };
  return {
    ...base,
    missing: charterMissing(base),
    canApprove: !base.approvedAt && a.sponsorPersonId === auth.personId,
    canEdit: !base.approvedAt && (auth.role === "pmo" || (auth.role !== "viewer" && a.isManager)),
  };
}

export function getCharter(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => loadCharter(tx, auth, await tradReadable(tx, auth, projectId)));
}

/** Rascunho do TAP: Gerente e PMO; aprovado, não muda mais (decisão do Igor). */
export function updateCharter(db: Db, auth: AuthCtx, projectId: string, input: CharterInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradEditable(tx, auth, projectId, "edita o TAP", true);
    const cur = await loadCharter(tx, auth, a, true);
    if (cur.approvedAt) {
      throw new RuleError(422, "TRD-01", "O TAP aprovado pelo patrocinador não muda mais.", [
        `TAP em rascunho (aprovado em ${brDate(cur.approvedAt)})`,
      ]);
    }
    const set: ReturnType<typeof sql>[] = [];
    const put = (col: string, v: unknown) => set.push(sql`${sql.identifier(col)} = ${v}`);
    const blank = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
    if (input.objective !== undefined) put("objective", blank(input.objective));
    if (input.justification !== undefined) put("justification", blank(input.justification));
    if (input.macroScope !== undefined) put("macro_scope", blank(input.macroScope));
    if (input.outOfScope !== undefined) put("out_of_scope", blank(input.outOfScope));
    if (input.assumptions !== undefined) put("assumptions", blank(input.assumptions));
    if (input.constraints !== undefined) put("constraints", blank(input.constraints));
    if (input.keyMilestones !== undefined) put("key_milestones", JSON.stringify(input.keyMilestones));
    if (input.estimatedBudget !== undefined) put("estimated_budget", input.estimatedBudget ?? null);
    if (input.keyStakeholders !== undefined) put("key_stakeholders", blank(input.keyStakeholders));
    if (input.successCriteria !== undefined) put("success_criteria", blank(input.successCriteria));
    if (set.length) await tx.execute(sql`update charter set ${sql.join(set, sql`, `)} where project_id = ${projectId}`);
    return loadCharter(tx, auth, a);
  });
}

/** TRD-01: só o patrocinador aprova, e só o TAP completo. */
export function approveCharter(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    if (!a.sponsorPersonId || a.sponsorPersonId !== auth.personId) {
      throw new RuleError(403, "TRD-01", "Só o patrocinador do projeto aprova o TAP.", [
        `Ser o patrocinador do projeto${a.sponsorName ? ` (${a.sponsorName})` : ""}`,
      ]);
    }
    const cur = await loadCharter(tx, auth, a, true);
    if (cur.approvedAt) {
      throw new RuleError(422, "VALIDATION", "O TAP já foi aprovado.", [`TAP em rascunho (aprovado em ${brDate(cur.approvedAt)})`]);
    }
    if (cur.missing.length) {
      throw new RuleError(422, "TRD-01", "O TAP está incompleto e não pode ser aprovado.", cur.missing);
    }
    await setAuditTag(tx, "method_action", null);
    await tx.execute(sql`update charter set approved_by = ${auth.userId}, approved_at = now() where project_id = ${projectId}`);
    await setAuditTag(tx, null, null);
    return loadCharter(tx, auth, a);
  });
}

// ---------------------------------------------------------------- gates

/**
 * Avança a fase (§4.1). Gates só avançam: G1 (TRD-01), G2 (TRD-04),
 * G3 (TRD-14) e G4 (TRD-15). Gerente do projeto ou PMO.
 */
export function advancePhase(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradEditable(tx, auth, projectId, "avança a fase", true);
    if (a.status !== "active") {
      throw new RuleError(422, "VALIDATION", "Projeto encerrado ou cancelado não muda de fase.", ["Projeto ativo"]);
    }
    if (a.phase === "initiation") {
      const c = await loadCharter(tx, auth, a, true);
      const missing = [...c.missing];
      if (!c.approvedAt) missing.push(APPROVAL_MISSING);
      if (missing.length) {
        throw new RuleError(422, "TRD-01", "O Planejamento só abre com o TAP completo e aprovado pelo patrocinador.", missing);
      }
      await setAuditTag(tx, "state_change", null);
      await tx.execute(sql`update project set phase = 'planning' where id = ${projectId}`);
      await approveGate(tx, auth, projectId, "g1");
      await setAuditTag(tx, null, null);
      return { id: projectId, phase: "planning" as ProjectPhase };
    }
    if (a.phase === "planning") {
      // G2 (fatia 5a): a baseline v1 aprovada pelo patrocinador abre a Execução.
      const b = await tx.execute(sql`select 1 from baseline where project_id = ${projectId} limit 1`);
      if (!b.rows.length) {
        throw new RuleError(422, "TRD-04", "A Execução só abre com a baseline aprovada pelo patrocinador.", [
          "Baseline aprovada pelo patrocinador",
        ]);
      }
      await setAuditTag(tx, "state_change", null);
      await tx.execute(
        sql`update project set phase = 'execution',
              execution_started_on = (select (now() at time zone o.timezone)::date from organization o where o.id = app_org_id())
            where id = ${projectId}`,
      );
      await approveGate(tx, auth, projectId, "g2");
      await setAuditTag(tx, null, null);
      return { id: projectId, phase: "execution" as ProjectPhase };
    }
    if (a.phase === "execution") {
      // G3 (TRD-14, fatia 5b): todas as entregas aceitas ou canceladas por CR.
      await passG3(tx, projectId);
      await approveGate(tx, auth, projectId, "g3");
      return { id: projectId, phase: "closing" as ProjectPhase };
    }
    if (a.phase === "closing") {
      // G4 (TRD-15, fatia 5b): lições, riscos/issues encerrados e termo aprovado.
      await passG4(tx, projectId);
      await approveGate(tx, auth, projectId, "g4");
      return { id: projectId, phase: "closed" as ProjectPhase };
    }
    throw new RuleError(422, "VALIDATION", "Esta fase ainda não pode ser avançada.", ["Gate da fase atual cumprido"]);
  });
}

/** Na Iniciação só o TAP é editável (decisão do Igor, 04/12/2026). */
export function assertPlanningOpen(a: TradAccess): void {
  if (a.phase === "initiation" || a.phase === null) {
    throw new RuleError(422, "TRD-01", "A EAP e o cronograma abrem no Planejamento.", [
      "TAP aprovado pelo patrocinador e gate G1 (Avançar para Planejamento)",
    ]);
  }
}


// ---------------------------------------------------------------- troca de papéis

/**
 * Decisões do Igor (04/12/2026): só o PMO troca patrocinador ou gerente, como
 * ação própria do método, auditada e com motivo; o TAP aprovado continua
 * aprovado; patrocinador e gerente são pessoas diferentes. É a saída que a
 * USR-06 exige antes de desativar quem ocupa esses papéis.
 */
export async function changeRequiredRoles(db: Db, auth: AuthCtx, projectId: string, input: RequiredRolesInput) {
  assertCan(auth, "changeRequiredRoles");
  const reason = input.reason.trim();
  if (reason.length < CORRECTION_REASON_MIN) {
    throw new RuleError(422, "VALIDATION", "A troca precisa de um motivo.", [
      `Motivo com no mínimo ${CORRECTION_REASON_MIN} caracteres`,
    ]);
  }
  if (!input.sponsorPersonId && !input.managerPersonId) {
    throw new RuleError(422, "VALIDATION", "Nada a trocar.", ["Novo patrocinador ou novo gerente"]);
  }
  await withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    const sponsor = input.sponsorPersonId ?? a.sponsorPersonId;
    const manager = input.managerPersonId ?? a.managerPersonId;
    if (sponsor === a.sponsorPersonId && manager === a.managerPersonId) {
      throw new RuleError(422, "VALIDATION", "Nada a trocar: as pessoas informadas já ocupam os papéis.", [
        "Pessoa diferente da atual",
      ]);
    }
    assertDistinctRoles(sponsor, manager);
    if (input.sponsorPersonId) await assertActivePerson(tx, input.sponsorPersonId, "Patrocinador");
    if (input.managerPersonId) await assertActivePerson(tx, input.managerPersonId, "Gerente do projeto");

    await setAuditTag(tx, "method_action", reason);
    await tx.execute(
      sql`update project set sponsor_person_id = ${sponsor}, manager_person_id = ${manager} where id = ${projectId}`,
    );
    for (const [role, before, after] of [
      ["sponsor", a.sponsorPersonId, sponsor],
      ["project_manager", a.managerPersonId, manager],
    ] as const) {
      if (before && before !== after) {
        await tx.execute(
          sql`update project_member set archived_at = now()
              where project_id = ${projectId} and person_id = ${before} and role = ${role} and archived_at is null`,
        );
      }
    }
    await addRequiredRoles(tx, projectId, sponsor!, manager!);
    await setAuditTag(tx, null, null);
    const people = new Set([a.sponsorPersonId, a.managerPersonId, sponsor, manager].filter((x): x is string => !!x));
    for (const p of people) await evaluateOverload(tx, p);
  });
  return getProject(db, auth, projectId);
}
