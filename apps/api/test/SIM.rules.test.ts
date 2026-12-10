// Regras do Projeto Simples (docs/spec/06-projeto-simples-e-quadro-operacional.md §6.1)
// e saúde "Prazo simples" (§8.1). Decisões do Igor de 04/12/2026 em docs/progresso.md.
import { afterAll, inject, describe, expect, test } from "vitest";
import ExcelJS from "exceljs";
import { createDb } from "../src/db/client.js";
import { runDailySweep } from "../src/services/sweep-service.js";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();
const { db: sweepDb, pool: sweepPool } = createDb(inject("dbAppUrl"));
afterAll(() => sweepPool.end());

type Ck = string;

/** "Hoje" no fuso da organização, como o servidor calcula. */
async function orgToday(orgId: string, offsetDays = 0): Promise<string> {
  const { rows } = await s.ownerQuery<{ d: string }>(
    orgId,
    "select ((now() at time zone o.timezone)::date + $1::int)::text as d from organization o where o.id = $2",
    [offsetDays, orgId],
  );
  return rows[0]!.d;
}

/** Org com Gestor (Responsável do projeto), Colaborador membro, Colaborador de fora, Leitor membro e PMO. */
async function scenario() {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "viewer"]);
  const [pmoU, mgrU, colabU, outsiderU, viewerU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const created = await s.call(mgr, "POST", "/api/projects", {
    code: `S-${org.tag}`, name: "Mudança do escritório", type: "simple",
  });
  expect(created.statusCode).toBe(201);
  const projectId: string = created.json().id;
  for (const [u, role] of [[colabU, "member"], [viewerU, "member"]] as const) {
    const r = await s.call(mgr, "POST", `/api/projects/${projectId}/members`, { personId: u.personId, role });
    expect(r.statusCode).toBe(201);
  }
  return {
    ...org, projectId, mgr, mgrU, colabU, outsiderU, viewerU, pmoU,
    pmo: await s.login(pmoU),
    colab: await s.login(colabU),
    outsider: await s.login(outsiderU),
    viewer: await s.login(viewerU),
  };
}

async function newTask(ck: Ck, projectId: string, body: Record<string, unknown>) {
  const r = await s.call(ck, "POST", `/api/projects/${projectId}/tasks`, body);
  if (r.statusCode !== 201) throw new Error(`criar tarefa: ${r.statusCode} ${r.body}`);
  return r.json() as { task: TaskDto; adjusted: TaskDto[] };
}

interface TaskDto {
  id: string;
  code: string;
  name: string;
  plannedStart: string | null;
  plannedFinish: string | null;
  status: string;
  simpleStatusId: string;
  predecessorIds: string[];
  responsiblePersonId: string | null;
}

async function getTask(ck: Ck, projectId: string, id: string): Promise<TaskDto> {
  const r = await s.call(ck, "GET", `/api/projects/${projectId}/tasks`);
  expect(r.statusCode).toBe(200);
  const t = (r.json() as TaskDto[]).find((x) => x.id === id);
  if (!t) throw new Error("tarefa não listada");
  return t;
}

async function statusId(ck: Ck, category: string): Promise<string> {
  const r = await s.call(ck, "GET", "/api/simple-statuses");
  expect(r.statusCode).toBe(200);
  return (r.json() as { id: string; category: string }[]).find((x) => x.category === category)!.id;
}

async function openAlert(orgId: string, taskId: string) {
  const { rows } = await s.ownerQuery<{ owner_person_id: string | null; severity: string }>(
    orgId,
    "select owner_person_id, severity::text from alert where rule_code = 'SIM-03' and entity_id = $1 and resolved_at is null",
    [taskId],
  );
  return rows;
}

async function health(ck: Ck, projectId: string) {
  const r = await s.call(ck, "GET", "/api/projects");
  expect(r.statusCode).toBe(200);
  return (r.json() as { id: string; health: { overall: string; schedule: string } | null }[]).find((p) => p.id === projectId)!
    .health;
}

// --------------------------------------------------------------------------
describe("SIM-01 término não pode ser anterior ao início", () => {
  test("SIM-01 salvar com término antes do início é recusado (criar e editar) e nada é gravado", async () => {
    const { orgId, projectId, colab } = await scenario();
    const bad = await s.call(colab, "POST", `/api/projects/${projectId}/tasks`, {
      name: "Contratar mudança", plannedStart: "2027-03-10", plannedFinish: "2027-03-09",
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toMatchObject({ code: "SIM-01" });
    expect(bad.json().missing).toContain("Término em ou após o início");
    const { rows } = await s.ownerQuery(orgId, "select count(*)::int as n from task where project_id = $1", [projectId]);
    expect(rows[0]!.n).toBe(0);

    const { task } = await newTask(colab, projectId, { name: "Contratar", plannedStart: "2027-03-10", plannedFinish: "2027-03-10" });
    const up = await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${task.id}`, { plannedStart: "2027-03-11" });
    expect(up.statusCode).toBe(422);
    expect(up.json().code).toBe("SIM-01");
    expect((await getTask(colab, projectId, task.id)).plannedStart).toBe("2027-03-10");
  });

  test("SIM-01 mesma data no início e no término é aceita", async () => {
    const { projectId, colab } = await scenario();
    const { task } = await newTask(colab, projectId, { name: "Marco", plannedStart: "2027-03-10", plannedFinish: "2027-03-10" });
    expect(task.plannedFinish).toBe("2027-03-10");
  });

  test("SIM-01 o banco também recusa término antes do início", async () => {
    const { orgId, projectId } = await scenario();
    await expect(
      s.ownerQuery(orgId, "insert into task (project_id, name, code, planned_start, planned_finish, status, rank) values ($1, 'x', '99', '2027-03-10', '2027-03-01', 'not_started', 'm')", [projectId]),
    ).rejects.toThrow(/task_planned_range/);
  });
});

// --------------------------------------------------------------------------
// Março de 2027: seg 01, sex 05, seg 08 (feriado no teste), ter 09.
describe("SIM-02 tarefa com dependência é empurrada quando a antecessora atrasa", () => {
  test("SIM-02 atrasar A move B ('depois de A') para o dia útil seguinte, pulando fim de semana e feriado, mantendo a duração", async () => {
    const { orgId, projectId, colab } = await scenario();
    await s.ownerQuery(orgId, "insert into holiday (date, name, source) values ('2027-03-08', 'Feriado de teste', 'manual')");
    const { task: a } = await newTask(colab, projectId, { name: "A", plannedStart: "2027-03-01", plannedFinish: "2027-03-03" });
    const { task: b } = await newTask(colab, projectId, {
      name: "B", plannedStart: "2027-03-04", plannedFinish: "2027-03-05", predecessorIds: [a.id],
    });
    expect(b.predecessorIds).toEqual([a.id]);

    const up = await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { plannedFinish: "2027-03-05" });
    expect(up.statusCode).toBe(200);
    // Sexta 05 → sábado, domingo e feriado na segunda 08 → terça 09; 2 dias úteis → quarta 10.
    const moved = await getTask(colab, projectId, b.id);
    expect(moved).toMatchObject({ plannedStart: "2027-03-09", plannedFinish: "2027-03-10" });
    expect(up.json().adjusted).toEqual([expect.objectContaining({ id: b.id, plannedStart: "2027-03-09" })]);
  });

  test("SIM-02 o empurrão passa adiante em cascata (A → B → C)", async () => {
    const { projectId, colab } = await scenario();
    const { task: a } = await newTask(colab, projectId, { name: "A", plannedStart: "2027-03-01", plannedFinish: "2027-03-02" });
    const { task: b } = await newTask(colab, projectId, { name: "B", plannedStart: "2027-03-03", plannedFinish: "2027-03-04", predecessorIds: [a.id] });
    const { task: c } = await newTask(colab, projectId, { name: "C", plannedStart: "2027-03-05", plannedFinish: "2027-03-05", predecessorIds: [b.id] });
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { plannedFinish: "2027-03-03" });
    expect(await getTask(colab, projectId, b.id)).toMatchObject({ plannedStart: "2027-03-04", plannedFinish: "2027-03-05" });
    expect(await getTask(colab, projectId, c.id)).toMatchObject({ plannedStart: "2027-03-08", plannedFinish: "2027-03-08" });
  });

  test("SIM-02 com várias antecessoras, B segue a que termina por último", async () => {
    const { projectId, colab } = await scenario();
    const { task: a1 } = await newTask(colab, projectId, { name: "A1", plannedStart: "2027-03-01", plannedFinish: "2027-03-02" });
    const { task: a2 } = await newTask(colab, projectId, { name: "A2", plannedStart: "2027-03-01", plannedFinish: "2027-03-03" });
    const { task: b } = await newTask(colab, projectId, {
      name: "B", plannedStart: "2027-03-04", plannedFinish: "2027-03-04", predecessorIds: [a1.id, a2.id],
    });
    // A1 passa a terminar depois de A2: B vai para o dia útil seguinte ao término de A1.
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a1.id}`, { plannedFinish: "2027-03-04" });
    expect(await getTask(colab, projectId, b.id)).toMatchObject({ plannedStart: "2027-03-05", plannedFinish: "2027-03-05" });
  });

  test("SIM-02 adiantar A não puxa B de volta", async () => {
    const { projectId, colab } = await scenario();
    const { task: a } = await newTask(colab, projectId, { name: "A", plannedStart: "2027-03-01", plannedFinish: "2027-03-03" });
    const { task: b } = await newTask(colab, projectId, { name: "B", plannedStart: "2027-03-08", plannedFinish: "2027-03-09", predecessorIds: [a.id] });
    const up = await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { plannedFinish: "2027-03-01" });
    expect(up.json().adjusted).toEqual([]);
    expect(await getTask(colab, projectId, b.id)).toMatchObject({ plannedStart: "2027-03-08", plannedFinish: "2027-03-09" });
  });

  test("SIM-02 criar B 'depois de A' com início antes do término de A já ajusta B", async () => {
    const { projectId, colab } = await scenario();
    const { task: a } = await newTask(colab, projectId, { name: "A", plannedStart: "2027-03-01", plannedFinish: "2027-03-03" });
    const r = await newTask(colab, projectId, { name: "B", plannedStart: "2027-03-02", plannedFinish: "2027-03-02", predecessorIds: [a.id] });
    expect(r.task).toMatchObject({ plannedStart: "2027-03-04", plannedFinish: "2027-03-04" });
  });

  test("SIM-02 só empurra quando há sobreposição: começar no sábado depois de A (sexta) não move B", async () => {
    const { projectId, colab } = await scenario();
    const { task: a } = await newTask(colab, projectId, { name: "A", plannedStart: "2027-03-01", plannedFinish: "2027-03-05" });
    const { task: b } = await newTask(colab, projectId, {
      name: "B", plannedStart: "2027-03-06", plannedFinish: "2027-03-09", predecessorIds: [a.id],
    });
    expect(b).toMatchObject({ plannedStart: "2027-03-06", plannedFinish: "2027-03-09" });
    // A passa a terminar na segunda 08: agora há sobreposição; B vai para terça 09 com 2 dias úteis.
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { plannedFinish: "2027-03-08" });
    expect(await getTask(colab, projectId, b.id)).toMatchObject({ plannedStart: "2027-03-09", plannedFinish: "2027-03-10" });
  });

  test("SIM-02 dependência em ciclo é recusada e nada muda", async () => {
    const { projectId, colab } = await scenario();
    const { task: a } = await newTask(colab, projectId, { name: "A", plannedStart: "2027-03-01", plannedFinish: "2027-03-01" });
    const { task: b } = await newTask(colab, projectId, { name: "B", plannedStart: "2027-03-02", plannedFinish: "2027-03-02", predecessorIds: [a.id] });
    const { task: c } = await newTask(colab, projectId, { name: "C", plannedStart: "2027-03-03", plannedFinish: "2027-03-03", predecessorIds: [b.id] });
    const loop = await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { predecessorIds: [c.id] });
    expect(loop.statusCode).toBe(422);
    expect(loop.json().code).toBe("SIM-02");
    const self = await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { predecessorIds: [a.id] });
    expect(self.statusCode).toBe(422);
    expect((await getTask(colab, projectId, a.id)).predecessorIds).toEqual([]);
  });

  test("SIM-02 antecessora de outro projeto é recusada", async () => {
    const one = await scenario();
    const other = await s.call(one.mgr, "POST", "/api/projects", { code: `O-${one.tag}`, name: "Outro", type: "simple" });
    const { task: foreign } = await newTask(one.mgr, other.json().id, { name: "X" });
    const r = await s.call(one.mgr, "POST", `/api/projects/${one.projectId}/tasks`, { name: "B", predecessorIds: [foreign.id] });
    expect(r.statusCode).toBe(422);
  });
});

// --------------------------------------------------------------------------
describe("SIM-03 tarefa vencida e não concluída gera alerta", () => {
  test("SIM-03 tarefa com término ontem gera alerta ao responsável; o Responsável do projeto também vê", async () => {
    const { orgId, projectId, colab, colabU, mgr } = await scenario();
    const y = await orgToday(orgId, -1);
    const { task } = await newTask(colab, projectId, {
      name: "Empacotar arquivo", plannedStart: y, plannedFinish: y, responsiblePersonId: colabU.personId,
    });
    const alerts = await openAlert(orgId, task.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.owner_person_id).toBe(colabU.personId);

    const mine = await s.call(colab, "GET", "/api/alerts");
    expect(mine.statusCode).toBe(200);
    expect(mine.json()).toEqual(expect.arrayContaining([expect.objectContaining({ ruleCode: "SIM-03", entityId: task.id })]));
    const mgrList = await s.call(mgr, "GET", "/api/alerts");
    expect(mgrList.json()).toEqual(expect.arrayContaining([expect.objectContaining({ ruleCode: "SIM-03", entityId: task.id })]));
  });

  test("SIM-03 sem responsável na tarefa, o dono do alerta é o Responsável do projeto", async () => {
    const { orgId, projectId, colab, mgrU } = await scenario();
    const y = await orgToday(orgId, -1);
    const { task } = await newTask(colab, projectId, { name: "Sem dono", plannedStart: y, plannedFinish: y });
    expect((await openAlert(orgId, task.id))[0]!.owner_person_id).toBe(mgrU.personId);
  });

  test("SIM-03 Responsável com perfil Colaborador importa, vê o alerta e, ao ser trocado, o dono muda", async () => {
    const org = await s.newOrg(["pmo", "manager", "contributor"]);
    const [pmoU, mgrU, colabU] = org.list;
    const pmo = await s.login(pmoU!);
    const p = await s.call(pmo, "POST", "/api/projects", {
      code: `R-${org.tag}`, name: "Do colaborador", type: "simple", responsiblePersonId: colabU!.personId,
    });
    expect(p.statusCode).toBe(201);
    const projectId = p.json().id as string;
    const colab = await s.login(colabU!);
    const y = await orgToday(org.orgId, -1);
    const imp = await s.call(colab, "POST", `/api/projects/${projectId}/import`, {
      rows: [["Vencida", y, y]], mapping: { name: 0, start: 1, finish: 2 },
    });
    expect(imp.statusCode).toBe(201);
    const taskId = ((await s.call(colab, "GET", `/api/projects/${projectId}/tasks`)).json() as TaskDto[])[0]!.id;
    expect((await openAlert(org.orgId, taskId))[0]!.owner_person_id).toBe(colabU!.personId);
    expect((await s.call(colab, "GET", "/api/alerts")).json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleCode: "SIM-03", entityId: taskId })]),
    );

    // Troca de Responsável: o Gestor entra, o colaborador sai; o alerta passa ao novo dono.
    expect((await s.call(pmo, "POST", `/api/projects/${projectId}/members`, { personId: mgrU!.personId, role: "responsible" })).statusCode).toBe(201);
    const members = (await s.call(pmo, "GET", `/api/projects/${projectId}/members`)).json() as { id: string; personId: string }[];
    const old = members.find((m) => m.personId === colabU!.personId)!;
    expect((await s.call(pmo, "DELETE", `/api/projects/${projectId}/members/${old.id}`)).statusCode).toBe(200);
    expect((await openAlert(org.orgId, taskId))[0]!.owner_person_id).toBe(mgrU!.personId);
  });

  test("SIM-03 concluir ou cancelar a tarefa resolve o alerta; término hoje não gera alerta", async () => {
    const { orgId, projectId, colab } = await scenario();
    const y = await orgToday(orgId, -1);
    const today = await orgToday(orgId);
    const { task: t1 } = await newTask(colab, projectId, { name: "T1", plannedStart: y, plannedFinish: y });
    const { task: t2 } = await newTask(colab, projectId, { name: "T2", plannedStart: y, plannedFinish: y });
    const { task: t3 } = await newTask(colab, projectId, { name: "T3", plannedStart: today, plannedFinish: today });
    expect(await openAlert(orgId, t1.id)).toHaveLength(1);
    expect(await openAlert(orgId, t3.id)).toHaveLength(0);

    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${t1.id}`, { simpleStatusId: await statusId(colab, "completed") });
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${t2.id}`, { simpleStatusId: await statusId(colab, "cancelled") });
    expect(await openAlert(orgId, t1.id)).toHaveLength(0);
    expect(await openAlert(orgId, t2.id)).toHaveLength(0);

    // Reabrir a tarefa vencida faz o alerta voltar.
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${t1.id}`, { simpleStatusId: await statusId(colab, "in_progress") });
    expect(await openAlert(orgId, t1.id)).toHaveLength(1);
    // Adiar o término para depois de hoje resolve.
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${t1.id}`, { plannedFinish: today });
    expect(await openAlert(orgId, t1.id)).toHaveLength(0);
  });

  test("SIM-03 a varredura diária abre o alerta quando o dia vira", async () => {
    const { orgId, projectId, colab } = await scenario();
    const today = await orgToday(orgId);
    const tomorrow = await orgToday(orgId, 1);
    const { task } = await newTask(colab, projectId, { name: "Vence hoje", plannedStart: today, plannedFinish: today });
    expect(await openAlert(orgId, task.id)).toHaveLength(0);
    await runDailySweep(sweepDb, { today: tomorrow, orgIds: [orgId] });
    expect(await openAlert(orgId, task.id)).toHaveLength(1);
    // A varredura é idempotente: rodar de novo não abre outro.
    await runDailySweep(sweepDb, { today: tomorrow, orgIds: [orgId] });
    expect(await openAlert(orgId, task.id)).toHaveLength(1);
  });

  test("SIM-03 arquivar a tarefa resolve o alerta", async () => {
    const { orgId, projectId, colab } = await scenario();
    const y = await orgToday(orgId, -1);
    const { task } = await newTask(colab, projectId, { name: "Vencida", plannedStart: y, plannedFinish: y });
    expect((await s.call(colab, "DELETE", `/api/projects/${projectId}/tasks/${task.id}`)).statusCode).toBe(200);
    expect(await openAlert(orgId, task.id)).toHaveLength(0);
  });
});

// --------------------------------------------------------------------------
describe("SIM-04 saúde por prazo (sem EVM)", () => {
  test("SIM-04 projeto Simples aparece na lista com saúde calculada: verde, âmbar (até 10%), vermelho (mais de 10%)", async () => {
    const { orgId, projectId, mgr, pmo } = await scenario();
    // Fatia 9a: riscos e issues valem em todos os tipos, então a geral já é verde sem tarefas.
    expect(await health(mgr, projectId)).toMatchObject({ overall: "green", schedule: "n_a" });

    const y = await orgToday(orgId, -1);
    const later = await orgToday(orgId, 30);
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      ids.push((await newTask(mgr, projectId, { name: `T${i}`, plannedStart: later, plannedFinish: later })).task.id);
    }
    expect(await health(mgr, projectId)).toMatchObject({ overall: "green", schedule: "green" });

    // 1 de 10 vencida = 10% → âmbar.
    await s.call(mgr, "PATCH", `/api/projects/${projectId}/tasks/${ids[0]}`, { plannedStart: y, plannedFinish: y });
    expect(await health(mgr, projectId)).toMatchObject({ overall: "amber", schedule: "amber" });

    // 2 de 10 → 20% → vermelho. O PMO vê a mesma saúde no portfólio.
    await s.call(mgr, "PATCH", `/api/projects/${projectId}/tasks/${ids[1]}`, { plannedStart: y, plannedFinish: y });
    expect(await health(pmo, projectId)).toMatchObject({ overall: "red", schedule: "red" });
  });

  test("SIM-04 tarefa cancelada fica fora da conta e a concluída não conta como vencida", async () => {
    const { orgId, projectId, mgr } = await scenario();
    const y = await orgToday(orgId, -1);
    const later = await orgToday(orgId, 30);
    const a = (await newTask(mgr, projectId, { name: "Vencida", plannedStart: y, plannedFinish: y })).task;
    await newTask(mgr, projectId, { name: "Em dia", plannedStart: later, plannedFinish: later });
    expect(await health(mgr, projectId)).toMatchObject({ schedule: "red" }); // 1 de 2 = 50%

    await s.call(mgr, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { simpleStatusId: await statusId(mgr, "cancelled") });
    expect(await health(mgr, projectId)).toMatchObject({ schedule: "green" }); // 0 de 1
    await s.call(mgr, "PATCH", `/api/projects/${projectId}/tasks/${a.id}`, { simpleStatusId: await statusId(mgr, "completed") });
    expect(await health(mgr, projectId)).toMatchObject({ schedule: "green" }); // 0 de 2
  });

  test("SIM-04 a varredura diária recalcula a saúde quando o dia vira", async () => {
    const { orgId, projectId, mgr } = await scenario();
    const today = await orgToday(orgId);
    await newTask(mgr, projectId, { name: "Vence hoje", plannedStart: today, plannedFinish: today });
    expect(await health(mgr, projectId)).toMatchObject({ schedule: "green" });
    await runDailySweep(sweepDb, { today: await orgToday(orgId, 1), orgIds: [orgId] });
    expect(await health(mgr, projectId)).toMatchObject({ schedule: "red" });
  });

  test("SIM-04 a saúde é calculada no servidor: não aceita valor digitado", async () => {
    const { projectId, mgr, pmo } = await scenario();
    for (const ck of [mgr, pmo]) {
      const r = await s.call(ck, "POST", `/api/projects/${projectId}/tasks`, { name: "x", health: "green" });
      expect(r.statusCode).toBe(201); // campo desconhecido é ignorado
    }
    expect(await health(mgr, projectId)).toMatchObject({ schedule: "green" });
  });
});

describe("SIM-05 promoção para Tradicional", () => {
  /** Simples com dois grupos, uma tarefa sem grupo e uma dependência. */
  async function simpleWithHistory() {
    const sc = await scenario();
    const a = await newTask(sc.mgr, sc.projectId, {
      name: "Levantar layout", groupName: "Planejamento", plannedStart: "2027-03-01", plannedFinish: "2027-03-03",
      responsiblePersonId: sc.colabU.personId,
    });
    const b = await newTask(sc.mgr, sc.projectId, {
      name: "Contratar mudança", groupName: "Execução", plannedStart: "2027-03-04", plannedFinish: "2027-03-05",
      predecessorIds: [a.task.id],
    });
    const c = await newTask(sc.mgr, sc.projectId, { name: "Avisar clientes" });
    // Histórico antes da promoção: uma edição auditada.
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/tasks/${a.task.id}`, { name: "Levantar layout novo" });
    return { ...sc, a: a.task.id, b: b.task.id, c: c.task.id };
  }

  test("SIM-05 após promover, a auditoria anterior continua acessível e os ids se mantêm", async () => {
    const sc = await simpleWithHistory();
    const auditBefore = await s.call(sc.pmo, "GET", `/api/audit?entityType=task&entityId=${sc.a}`);
    expect(auditBefore.statusCode, auditBefore.body).toBe(200);
    const nBefore = (auditBefore.json() as unknown[]).length;
    expect(nBefore).toBeGreaterThanOrEqual(2);

    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/promote`, {
      sponsorPersonId: sc.colabU.personId, managerPersonId: sc.mgrU.personId, startDate: "2027-03-01",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ id: sc.projectId, type: "traditional", phase: "initiation" });

    const auditAfter = await s.call(sc.pmo, "GET", `/api/audit?entityType=task&entityId=${sc.a}`);
    expect((auditAfter.json() as unknown[]).length).toBeGreaterThan(nBefore);
    const projAudit = await s.ownerQuery<{ n: number }>(
      sc.orgId,
      "select count(*)::int as n from audit_log where entity_type = 'project' and entity_id = $1 and occurred_at < (select promoted_from_simple_at from project where id = $1)",
      [sc.projectId],
    );
    expect(projAudit.rows[0]!.n).toBeGreaterThanOrEqual(1);
    const ptype = await s.ownerQuery<{ action: string }>(
      sc.orgId,
      "select action::text from audit_log where entity_type = 'project' and entity_id = $1 and after->>'type' = 'traditional' and before->>'type' = 'simple'",
      [sc.projectId],
    );
    expect(ptype.rows.map((x) => x.action)).toEqual(["method_action"]);

    // Mesmas tarefas, agora no cronograma do Tradicional, com a dependência mantida.
    const sch = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/schedule`);
    expect(sch.statusCode, sch.body).toBe(200);
    const ids = (sch.json().tasks as { id: string }[]).map((t) => t.id).sort();
    expect(ids).toEqual([sc.a, sc.b, sc.c].sort());
    expect(sch.json().dependencies).toEqual([expect.objectContaining({ predecessorId: sc.a, successorId: sc.b, type: "fs", lagDays: 0 })]);
  });

  test("SIM-05 cada grupo vira Fase + Entrega + Pacote; sem grupo vai para 'Geral'; TAP pré-preenchido", async () => {
    const sc = await simpleWithHistory();
    const r = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/promote`, {
      sponsorPersonId: sc.colabU.personId, managerPersonId: sc.mgrU.personId, startDate: "2027-03-01",
    });
    expect(r.statusCode, r.body).toBe(200);
    const wbs = (await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/wbs`)).json() as {
      id: string; parentId: string | null; kind: string; name: string;
    }[];
    const phases = wbs.filter((n) => n.kind === "phase").map((n) => n.name);
    expect(phases).toEqual(["Planejamento", "Execução", "Geral"]);
    for (const name of phases) {
      const ph = wbs.find((n) => n.kind === "phase" && n.name === name)!;
      const del = wbs.find((n) => n.parentId === ph.id)!;
      expect(del).toMatchObject({ kind: "deliverable", name });
      expect(wbs.find((n) => n.parentId === del.id)).toMatchObject({ kind: "work_package", name });
    }
    const tasks = (await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/schedule`)).json().tasks as {
      id: string; wbsNodeId: string; durationDays: number;
    }[];
    const pkgOf = (id: string) => wbs.find((n) => n.id === tasks.find((t) => t.id === id)!.wbsNodeId)!.name;
    expect([pkgOf(sc.a), pkgOf(sc.b), pkgOf(sc.c)]).toEqual(["Planejamento", "Execução", "Geral"]);
    // Duração em dias úteis vinda das datas do Simples (3 e 2 dias); sem datas, 1.
    expect(tasks.find((t) => t.id === sc.a)!.durationDays).toBe(3);
    expect(tasks.find((t) => t.id === sc.c)!.durationDays).toBe(1);

    const charter = (await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/charter`)).json();
    expect(charter.macroScope).toContain("Planejamento");
    expect(charter.approvedAt).toBeNull();
    const members = (await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/members`)).json() as { role: string; personId: string }[];
    expect(members.map((m) => `${m.role}:${m.personId}`)).toEqual(
      expect.arrayContaining([`sponsor:${sc.colabU.personId}`, `project_manager:${sc.mgrU.personId}`]),
    );
    // A grade do Simples não vale mais para este projeto.
    expect((await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/tasks`, { name: "x" })).statusCode).toBe(422);
  });

  test("SIM-05 concluídas e canceladas ficam fora do CPM com as datas do Simples; papéis e alertas do Simples saem", async () => {
    const sc = await simpleWithHistory();
    const done = await statusId(sc.mgr, "completed");
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/tasks/${sc.a}`, { simpleStatusId: done });
    const r = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/promote`, {
      sponsorPersonId: sc.colabU.personId, managerPersonId: sc.mgrU.personId, startDate: "2027-03-01",
    });
    expect(r.statusCode, r.body).toBe(200);
    const tasks = (await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/schedule`)).json().tasks as {
      id: string; plannedStart: string; plannedFinish: string; earlyStart: number | null; isCritical: boolean;
    }[];
    const a = tasks.find((t) => t.id === sc.a)!;
    expect([a.plannedStart, a.plannedFinish]).toEqual(["2027-03-01", "2027-03-03"]);
    expect(a.earlyStart).toBeNull();
    // B dependia de A (concluída): agora começa no início do projeto.
    expect(tasks.find((t) => t.id === sc.b)!.plannedStart).toBe("2027-03-01");
    const members = (await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/members`)).json() as { role: string; personId: string }[];
    expect(members.filter((m) => m.role === "responsible" || m.role === "member")).toEqual([]);
    expect(members).toEqual(expect.arrayContaining([expect.objectContaining({ role: "team_member", personId: sc.colabU.personId })]));
    const open = await s.ownerQuery(sc.orgId, "select 1 from alert where project_id = $1 and rule_code = 'SIM-03' and resolved_at is null", [sc.projectId]);
    expect(open.rows).toHaveLength(0);
    const same = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/promote`, {
      sponsorPersonId: sc.mgrU.personId, managerPersonId: sc.mgrU.personId,
    });
    expect(same.statusCode).toBe(422);
  });

  test("SIM-05 o caminho inverso não existe; só PMO e Responsável promovem", async () => {
    const sc = await simpleWithHistory();
    const body = { sponsorPersonId: sc.colabU.personId, managerPersonId: sc.mgrU.personId, startDate: "2027-03-01" };
    for (const ck of [sc.colab, sc.viewer, sc.outsider]) {
      expect((await s.call(ck, "POST", `/api/projects/${sc.projectId}/promote`, body)).statusCode).toBe(403);
    }
    expect((await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/promote`, body)).statusCode).toBe(200);
    const again = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/promote`, body);
    expect(again.statusCode).toBe(422);
    expect(again.json().code).toBe("SIM-05");
  });
});

// --------------------------------------------------------------------------
describe("NUC-01 criação de projeto e permissões nas tarefas do Simples", () => {
  test("NUC-01 PMO e Gestor criam projeto; Colaborador, Leitor e Admin recebem 403", async () => {
    const org = await s.newOrg(["admin", "pmo", "manager", "contributor", "viewer"]);
    const [adminU, pmoU, mgrU, colabU, viewerU] = org.list;
    for (const u of [adminU!, colabU!, viewerU!]) {
      const r = await s.call(await s.login(u), "POST", "/api/projects", { code: `X-${u.username}`, name: "X", type: "simple" });
      expect(r.statusCode).toBe(403);
    }
    // Gestor vira Responsável do projeto que cria.
    const mgr = await s.login(mgrU!);
    const byMgr = await s.call(mgr, "POST", "/api/projects", { code: `G-${org.tag}`, name: "Do Gestor", type: "simple" });
    expect(byMgr.statusCode).toBe(201);
    const members = await s.call(mgr, "GET", `/api/projects/${byMgr.json().id}/members`);
    expect(members.json()).toEqual([expect.objectContaining({ personId: mgrU!.personId, role: "responsible" })]);

    // PMO indica o Responsável; sem ele, é recusado com o que falta.
    const pmo = await s.login(pmoU!);
    const noResp = await s.call(pmo, "POST", "/api/projects", { code: `P-${org.tag}`, name: "Do PMO", type: "simple" });
    expect(noResp.statusCode).toBe(422);
    expect(noResp.json().missing).toContain("Responsável do projeto");
    const byPmo = await s.call(pmo, "POST", "/api/projects", {
      code: `P-${org.tag}`, name: "Do PMO", type: "simple", responsiblePersonId: mgrU!.personId,
    });
    expect(byPmo.statusCode).toBe(201);
    // Código único por organização.
    const dup = await s.call(pmo, "POST", "/api/projects", {
      code: `P-${org.tag}`, name: "Repetido", type: "simple", responsiblePersonId: mgrU!.personId,
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().missing).toEqual(["Código do projeto ainda não usado na organização"]);
  });

  test("NUC-01 Scrum e Híbrido ainda não são criados (fatias 6 e 7)", async () => {
    const { users } = await s.newOrg(["manager"]);
    for (const type of ["scrum", "hybrid"]) {
      const r = await s.call(await s.login(users.manager!), "POST", "/api/projects", { code: `T-${type}`, name: "X", type });
      expect(r.statusCode).toBe(422);
    }
  });

  test("USR-05 Membro cria e edita tarefas; Leitor membro e Colaborador de fora não", async () => {
    const { projectId, colab, viewer, outsider, mgr } = await scenario();
    const { task } = await newTask(colab, projectId, { name: "Do membro" });
    expect((await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${task.id}`, { name: "Renomeada" })).statusCode).toBe(200);

    const v = await s.call(viewer, "POST", `/api/projects/${projectId}/tasks`, { name: "Do leitor" });
    expect(v.statusCode).toBe(403);
    expect((await s.call(viewer, "PATCH", `/api/projects/${projectId}/tasks/${task.id}`, { name: "x" })).statusCode).toBe(403);
    expect((await s.call(viewer, "GET", `/api/projects/${projectId}/tasks`)).statusCode).toBe(200);

    const o = await s.call(outsider, "POST", `/api/projects/${projectId}/tasks`, { name: "De fora" });
    expect(o.statusCode).toBe(403);
    expect(o.json().code).toBe("USR-05");
    expect((await s.call(outsider, "GET", `/api/projects/${projectId}/tasks`)).statusCode).toBe(403);

    // Importar é do Responsável (ou PMO), não do Membro.
    const imp = await s.call(colab, "POST", `/api/projects/${projectId}/import`, { rows: [["a"]], mapping: { name: 0 } });
    expect(imp.statusCode).toBe(403);
    expect((await s.call(mgr, "POST", `/api/projects/${projectId}/import`, { rows: [["a"]], mapping: { name: 0 } })).statusCode).toBe(201);
  });

  test("NUC-03 org B não lê tarefas da org A, nem por id direto", async () => {
    const a = await scenario();
    const { task } = await newTask(a.mgr, a.projectId, { name: "Segredo" });
    const b = await s.newOrg(["pmo"]);
    const pmoB = await s.login(b.users.pmo!);
    expect((await s.call(pmoB, "GET", `/api/projects/${a.projectId}/tasks`)).statusCode).toBe(404);
    expect((await s.call(pmoB, "PATCH", `/api/projects/${a.projectId}/tasks/${task.id}`, { name: "x" })).statusCode).toBe(404);
  });

  test("NUC-04 criar e editar tarefa grava auditoria com antes e depois", async () => {
    const { orgId, projectId, colab } = await scenario();
    const { task } = await newTask(colab, projectId, { name: "Auditada" });
    await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${task.id}`, { name: "Auditada 2" });
    const { rows } = await s.ownerQuery<{ action: string; before: { name: string } | null; after: { name: string } }>(
      orgId,
      "select action::text, before, after from audit_log where entity_type = 'task' and entity_id = $1 order by id",
      [task.id],
    );
    expect(rows.map((r) => r.action)).toEqual(["insert", "update"]);
    expect(rows[1]!.before!.name).toBe("Auditada");
    expect(rows[1]!.after.name).toBe("Auditada 2");
  });

  test("NUC-08 arquivar tarefa é lógico e some da grade", async () => {
    const { orgId, projectId, colab } = await scenario();
    const { task } = await newTask(colab, projectId, { name: "Arquivar" });
    expect((await s.call(colab, "DELETE", `/api/projects/${projectId}/tasks/${task.id}`)).statusCode).toBe(200);
    const list = await s.call(colab, "GET", `/api/projects/${projectId}/tasks`);
    expect((list.json() as TaskDto[]).map((t) => t.id)).not.toContain(task.id);
    const { rows } = await s.ownerQuery(orgId, "select archived_at from task where id = $1", [task.id]);
    expect(rows[0]!.archived_at).not.toBeNull();
  });
});

// --------------------------------------------------------------------------
describe("Status configuráveis do Simples (§6.1)", () => {
  test("NUC-01 só o PMO cria status; padrões: Não iniciada, Em andamento, Concluída, Cancelada", async () => {
    const { pmo, mgr, colab } = await scenario();
    const list = await s.call(colab, "GET", "/api/simple-statuses");
    expect((list.json() as { name: string; category: string }[]).map((x) => [x.name, x.category])).toEqual([
      ["Não iniciada", "not_started"],
      ["Em andamento", "in_progress"],
      ["Concluída", "completed"],
      ["Cancelada", "cancelled"],
    ]);
    expect((await s.call(mgr, "POST", "/api/simple-statuses", { name: "Aguardando", category: "in_progress" })).statusCode).toBe(403);
    const ok = await s.call(pmo, "POST", "/api/simple-statuses", { name: "Aguardando cliente", category: "in_progress" });
    expect(ok.statusCode).toBe(201);
  });

  test("SIM-03 status com nome próprio segue a categoria: 'Entregue' (concluída) não fica vencida", async () => {
    const { orgId, projectId, pmo, colab } = await scenario();
    const st = await s.call(pmo, "POST", "/api/simple-statuses", { name: "Entregue", category: "completed" });
    const y = await orgToday(orgId, -1);
    const { task } = await newTask(colab, projectId, { name: "T", plannedStart: y, plannedFinish: y });
    expect(await openAlert(orgId, task.id)).toHaveLength(1);
    const up = await s.call(colab, "PATCH", `/api/projects/${projectId}/tasks/${task.id}`, { simpleStatusId: st.json().id });
    expect(up.json().task).toMatchObject({ status: "completed", statusName: "Entregue" });
    expect(await openAlert(orgId, task.id)).toHaveLength(0);
  });

  test("Status em uso não é arquivado; a categoria não muda depois de criado", async () => {
    const { projectId, pmo, colab } = await scenario();
    const st = await s.call(pmo, "POST", "/api/simple-statuses", { name: "Em revisão", category: "in_progress" });
    await newTask(colab, projectId, { name: "T", simpleStatusId: st.json().id });
    expect((await s.call(pmo, "DELETE", `/api/simple-statuses/${st.json().id}`)).statusCode).toBe(422);
    const cat = await s.call(pmo, "PATCH", `/api/simple-statuses/${st.json().id}`, { category: "completed" });
    expect(cat.statusCode).toBe(422);
    expect((await s.call(pmo, "PATCH", `/api/simple-statuses/${st.json().id}`, { name: "Revisão" })).statusCode).toBe(200);
  });
});

// --------------------------------------------------------------------------
describe("Importação de planilha (§6.1, §11.4)", () => {
  const CSV = [
    "Código;Tarefa;Responsável;Início;Término;Depois de;Fase;%",
    "1;Levantar requisitos;{RESP};01/03/2027;03/03/2027;;Planejamento;50",
    "2;Contratar fornecedor;;04/03/2027;05/03/2027;1;Planejamento;",
    "3;Executar mudança;;08/03/2027;10/03/2027;2;Execução;",
  ].join("\n");
  const MAPPING = { code: 0, name: 1, responsible: 2, start: 3, finish: 4, after: 5, group: 6, percent: 7 };

  test("SIM-02 planilha importada vira tarefas com responsável, fase e dependências", async () => {
    const { projectId, mgr, colab, colabU } = await scenario();
    const persons = await s.call(mgr, "GET", "/api/persons");
    const colabName = (persons.json() as { id: string; name: string }[]).find((p) => p.id === colabU.personId)!.name;
    const prev = await s.call(mgr, "POST", `/api/projects/${projectId}/import/preview`, { text: CSV.replace("{RESP}", colabName) });
    expect(prev.statusCode).toBe(200);
    expect(prev.json().headers).toEqual(["Código", "Tarefa", "Responsável", "Início", "Término", "Depois de", "Fase", "%"]);
    expect(prev.json().rows).toHaveLength(3);

    const imp = await s.call(mgr, "POST", `/api/projects/${projectId}/import`, { rows: prev.json().rows, mapping: MAPPING });
    expect(imp.statusCode).toBe(201);
    expect(imp.json().created).toBe(3);

    const tasks = (await s.call(colab, "GET", `/api/projects/${projectId}/tasks`)).json() as (TaskDto & { groupName: string; percentComplete: string | null })[];
    expect(tasks.map((t) => t.name)).toEqual(["Levantar requisitos", "Contratar fornecedor", "Executar mudança"]);
    expect(tasks[0]).toMatchObject({ responsiblePersonId: colabU.personId, groupName: "Planejamento", plannedStart: "2027-03-01", plannedFinish: "2027-03-03" });
    expect(Number(tasks[0]!.percentComplete)).toBe(50);
    expect(tasks[1]!.predecessorIds).toEqual([tasks[0]!.id]);
    expect(tasks[2]!.predecessorIds).toEqual([tasks[1]!.id]);
  });

  test("SIM-01 uma linha com término antes do início recusa a importação inteira, indicando a linha", async () => {
    const { orgId, projectId, mgr } = await scenario();
    const rows = [
      ["1", "Boa", "", "01/03/2027", "02/03/2027", "", "", ""],
      ["2", "Ruim", "", "05/03/2027", "04/03/2027", "", "", ""],
      ["3", "Sem dono conhecido", "Fulano Inexistente", "", "", "", "", ""],
    ];
    const r = await s.call(mgr, "POST", `/api/projects/${projectId}/import`, { rows, mapping: MAPPING });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("SIM-01");
    expect(r.json().missing).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Linha 3: Término em ou após o início/),
        expect.stringMatching(/^Linha 4: .*Fulano Inexistente/),
      ]),
    );
    const { rows: n } = await s.ownerQuery(orgId, "select count(*)::int as n from task where project_id = $1", [projectId]);
    expect(n[0]!.n).toBe(0);
  });

  test("Importação lê .xlsx com datas do Excel e colado do Excel (TAB)", async () => {
    const { projectId, mgr } = await scenario();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Tarefas");
    ws.addRow(["Tarefa", "Início", "Término"]);
    ws.addRow(["Comprar caixas", new Date(Date.UTC(2027, 2, 1)), new Date(Date.UTC(2027, 2, 2))]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const prev = await s.call(mgr, "POST", `/api/projects/${projectId}/import/preview`, {
      fileName: "plano.xlsx", fileBase64: buf.toString("base64"),
    });
    expect(prev.statusCode).toBe(200);
    expect(prev.json()).toEqual({ headers: ["Tarefa", "Início", "Término"], rows: [["Comprar caixas", "2027-03-01", "2027-03-02"]] });

    const tsv = await s.call(mgr, "POST", `/api/projects/${projectId}/import/preview`, { text: "Tarefa\tInício\nA\t2027-03-01\n" });
    expect(tsv.json()).toEqual({ headers: ["Tarefa", "Início"], rows: [["A", "2027-03-01"]] });
  });
});

// --------------------------------------------------------------------------
describe("Apontamento de horas na tarefa (pendência da fatia 2)", () => {
  test("NUC-07 apontamento exige exatamente um alvo: só no projeto é recusado; tarefa de outro projeto também", async () => {
    const { orgId, projectId, mgr, colab, colabU, pmo } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { personId: colabU.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const { task } = await newTask(mgr, projectId, { name: "Com horas" });
    const noTarget = await s.call(colab, "POST", "/api/time-entries", { projectId, workDate: "2027-03-01", hours: 2 });
    expect(noTarget.statusCode).toBe(422);
    expect(noTarget.json().missing).toEqual(expect.arrayContaining([expect.stringMatching(/tarefa/)]));
    const ok = await s.call(colab, "POST", "/api/time-entries", { projectId, taskId: task.id, workDate: "2027-03-01", hours: 2 });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ taskId: task.id, taskName: "Com horas" });

    const other = await s.call(mgr, "POST", "/api/projects", { code: `Z-${orgId.slice(0, 6)}`, name: "Outro", type: "simple" });
    const { task: foreign } = await newTask(mgr, other.json().id, { name: "Alheia" });
    const wrong = await s.call(colab, "POST", "/api/time-entries", { projectId, taskId: foreign.id, workDate: "2027-03-01", hours: 1 });
    expect(wrong.statusCode).toBe(422);
    await expect(
      s.ownerQuery(orgId, "update time_entry set task_id = null where id = $1", [ok.json().id]),
    ).rejects.toThrow(/time_entry_exactly_one_target/);
  });
});
