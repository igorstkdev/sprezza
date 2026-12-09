// Ferramentas de gestão II — fatia 8b (docs/spec/07-ferramentas-de-gestao.md §7.1, §7.3, FER-05;
// docs/spec/13-modelo-de-dados.md: document, document_version, gate, project_canvas).
// Decisões do Igor de 08/12/2026 em docs/progresso.md.
import { createHash, randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";
import { trdFixtures } from "./trd-fixtures.js";

const s = await setupSuite();
const trd = trdFixtures(s);
type Ck = string;

async function req(ck: Ck, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown, expected = 200) {
  const r = await s.app.inject({
    method, url, headers: { cookie: ck }, ...(body === undefined ? {} : { payload: body as object }),
  });
  expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(expected);
  return r.body ? r.json() : null;
}

/** Corpo multipart/form-data com campos de texto e um arquivo. */
function multipart(fields: Record<string, string>, file?: { name: string; type: string; data: Buffer }) {
  const boundary = `----sprezza${randomUUID()}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ));
    parts.push(file.data, Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

function upload(ck: Ck, url: string, fields: Record<string, string>, file?: { name: string; type: string; data: Buffer }) {
  const m = multipart(fields, file);
  return s.app.inject({ method: "POST", url, headers: { cookie: ck, ...m.headers }, payload: m.payload });
}

const txt = (name: string, content: string) => ({ name, type: "text/plain", data: Buffer.from(content, "utf8") });
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** Projeto Simples do Gestor (Responsável), com um membro, um Leitor membro e alguém de fora. */
async function simpleScenario() {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "viewer"]);
  const [pmoU, mgrU, memberU, outsiderU, viewerU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const p = await req(mgr, "POST", "/api/projects", { code: `S-${org.tag}`, name: "Mudança de escritório", type: "simple" }, 201);
  for (const u of [memberU, viewerU]) {
    await req(mgr, "POST", `/api/projects/${p.id}/members`, { personId: u.personId, role: "team_member" }, 201);
  }
  return {
    ...org, projectId: p.id as string, base: `/api/projects/${p.id}`, pmoU, mgrU, memberU, outsiderU, viewerU, mgr,
    pmo: await s.login(pmoU), member: await s.login(memberU), outsider: await s.login(outsiderU), viewer: await s.login(viewerU),
  };
}

describe("FER-05 documentos com versões", () => {
  test("FER-05 Subir nova versão preserva a anterior para download", async () => {
    const sc = await simpleScenario();
    const r1 = await upload(sc.member, `${sc.base}/documents`, { title: "Planta do andar", folder: "Layout" }, txt("planta.txt", "versão um"));
    expect(r1.statusCode, r1.body).toBe(201);
    const doc = r1.json();
    expect(doc).toMatchObject({ title: "Planta do andar", folder: "Layout", currentVersion: 1 });
    expect(doc.versions).toHaveLength(1);
    expect(doc.versions[0]).toMatchObject({ version: 1, fileName: "planta.txt", sizeBytes: Buffer.byteLength("versão um"), sha256: sha("versão um") });

    const r2 = await upload(sc.mgr, `${sc.base}/documents/${doc.id}/versions`, {}, txt("planta-rev.txt", "versão dois, revisada"));
    expect(r2.statusCode, r2.body).toBe(201);
    const after = r2.json();
    expect(after.currentVersion).toBe(2);
    expect(after.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);

    // As duas versões continuam para download, byte a byte.
    for (const [v, content] of [[1, "versão um"], [2, "versão dois, revisada"]] as const) {
      const d = await s.app.inject({ method: "GET", url: `${sc.base}/documents/${doc.id}/versions/${v}/download`, headers: { cookie: sc.viewer } });
      expect(d.statusCode, d.body).toBe(200);
      expect(d.rawPayload.toString("utf8")).toBe(content);
      expect(sha(d.rawPayload)).toBe(sha(content));
      expect(d.headers["content-disposition"]).toContain("attachment");
    }
    const list = await req(sc.viewer, "GET", `${sc.base}/documents`);
    expect(list).toHaveLength(1);
    expect(list[0].versions).toHaveLength(2);
  });

  test("FER-05 versão não é sobrescrita nem apagada (rota e banco)", async () => {
    const sc = await simpleScenario();
    const doc = (await upload(sc.member, `${sc.base}/documents`, { title: "Contrato" }, txt("c.txt", "original"))).json();
    const m = multipart({}, txt("c.txt", "outra coisa"));
    const put = await s.app.inject({
      method: "PUT", url: `${sc.base}/documents/${doc.id}/versions/1`, headers: { cookie: sc.mgr, ...m.headers }, payload: m.payload,
    });
    expect(put.statusCode).toBe(422);
    expect(put.json().code).toBe("FER-05");
    expect(put.json().missing.join(" ")).toMatch(/nova versão/i);
    // Nem o papel da aplicação nem o dono do banco mudam ou apagam a versão.
    await expect(s.ownerQuery(sc.orgId, "update document_version set sha256 = 'x' where document_id = $1", [doc.id])).rejects.toThrow(/FER-05/);
    await expect(s.ownerQuery(sc.orgId, "delete from document_version where document_id = $1", [doc.id])).rejects.toThrow(/FER-05/);
    const c = await s.appRole.connect();
    try {
      await c.query("BEGIN");
      await c.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
      await expect(c.query("delete from document_version where document_id = $1", [doc.id])).rejects.toThrow(/permission denied/);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
    // Arquivar o documento não apaga as versões: o PMO ainda as vê pela auditoria/banco.
    await req(sc.mgr, "POST", `${sc.base}/documents/${doc.id}/archive`);
    expect(await req(sc.mgr, "GET", `${sc.base}/documents`)).toHaveLength(0);
    const { rows } = await s.ownerQuery<{ n: number }>(sc.orgId, "select count(*)::int as n from document_version where document_id = $1", [doc.id]);
    expect(rows[0]!.n).toBe(1);
    // Arquivado sai da lista, mas a versão continua para download.
    const dl = await s.call(sc.viewer, "GET", `${sc.base}/documents/${doc.id}/versions/1/download`);
    expect(dl.statusCode).toBe(200);
    expect(dl.rawPayload.toString("utf8")).toBe("original");
    // Documento arquivado não recebe nova versão.
    expect((await upload(sc.mgr, `${sc.base}/documents/${doc.id}/versions`, {}, txt("c.txt", "v2"))).statusCode).toBe(404);
  });

  test("FER-05 arquivo acima de 50 MB é recusado e nada é gravado", async () => {
    const sc = await simpleScenario();
    const big = { name: "grande.bin", type: "application/octet-stream", data: Buffer.alloc(50 * 1024 * 1024 + 1, 1) };
    const r = await upload(sc.member, `${sc.base}/documents`, { title: "Grande demais" }, big);
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().missing).toContain("Arquivo de até 50 MB");
    expect(await req(sc.member, "GET", `${sc.base}/documents`)).toHaveLength(0);
    // Exatamente 50 MB passa.
    const ok = await upload(sc.member, `${sc.base}/documents`, { title: "No limite" }, { ...big, data: Buffer.alloc(50 * 1024 * 1024, 1) });
    expect(ok.statusCode, ok.body).toBe(201);
  });

  test("Documentos: sem arquivo e sem título recusados; Leitor, quem é de fora e projeto encerrado recusam", async () => {
    const sc = await simpleScenario();
    const none = await upload(sc.member, `${sc.base}/documents`, { title: "Sem arquivo" });
    expect(none.statusCode).toBe(422);
    expect((await upload(sc.member, `${sc.base}/documents`, {}, txt("a.txt", "a"))).statusCode).toBe(422);
    const doc = (await upload(sc.member, `${sc.base}/documents`, { title: "Ata" }, txt("ata.txt", "ata"))).json();
    for (const ck of [sc.viewer, sc.outsider]) {
      expect((await upload(ck, `${sc.base}/documents`, { title: "X" }, txt("x.txt", "x"))).statusCode).toBe(403);
      expect((await upload(ck, `${sc.base}/documents/${doc.id}/versions`, {}, txt("x.txt", "x"))).statusCode).toBe(403);
    }
    // Leitor não edita nem arquiva; id de documento de outro projeto na URL não acha nada.
    expect((await s.call(sc.viewer, "PATCH", `${sc.base}/documents/${doc.id}`, { title: "Y" })).statusCode).toBe(403);
    expect((await s.call(sc.viewer, "POST", `${sc.base}/documents/${doc.id}/archive`)).statusCode).toBe(403);
    const other = await simpleScenario();
    const alien = (await upload(other.member, `${other.base}/documents`, { title: "Alheio" }, txt("x.txt", "x"))).json();
    expect((await s.call(sc.member, "GET", `${sc.base}/documents/${alien.id}/versions/1/download`)).statusCode).toBe(404);
    // Quem é de fora nem baixa (USR-05).
    expect((await s.call(sc.outsider, "GET", `${sc.base}/documents/${doc.id}/versions/1/download`)).statusCode).toBe(403);
    await s.ownerQuery(sc.orgId, "update project set status = 'closed' where id = $1", [sc.projectId]);
    expect((await upload(sc.mgr, `${sc.base}/documents`, { title: "X" }, txt("x.txt", "x"))).statusCode).toBe(422);
    expect((await upload(sc.mgr, `${sc.base}/documents/${doc.id}/versions`, {}, txt("x.txt", "x"))).statusCode).toBe(422);
    // Encerrado continua para consulta e download.
    expect((await s.call(sc.viewer, "GET", `${sc.base}/documents/${doc.id}/versions/1/download`)).statusCode).toBe(200);
  });

  test("Documentos: vínculo com risco e decisão do projeto; alvo de outro projeto é recusado", async () => {
    const sc = await simpleScenario();
    const risk = await req(sc.member, "POST", `${sc.base}/risks`, { title: "Atraso", category: "Prazo", probability: 2, impact: 2 }, 201);
    const d = (await upload(sc.member, `${sc.base}/documents`, { title: "Análise", linkedType: "risk", linkedId: risk.id }, txt("a.txt", "a"))).json();
    expect(d).toMatchObject({ linkedType: "risk", linkedId: risk.id });
    const other = await simpleScenario();
    const alien = await req(other.member, "POST", `${other.base}/risks`, { title: "Alheio", category: "x", probability: 1, impact: 1 }, 201);
    const bad = await upload(sc.member, `${sc.base}/documents`, { title: "Errado", linkedType: "risk", linkedId: alien.id }, txt("a.txt", "a"));
    expect(bad.statusCode).toBe(422);
    const dec = await req(sc.member, "POST", `${sc.base}/decisions`, { title: "Data", decision: "Sábado", decidedOn: "2027-01-10" }, 201);
    const patched = await req(sc.member, "PATCH", `${sc.base}/documents/${d.id}`, { title: "Análise final", folder: "Decisões", linkedType: "decision", linkedId: dec.id });
    expect(patched).toMatchObject({ title: "Análise final", folder: "Decisões", linkedType: "decision", currentVersion: 1 });
    expect((await s.call(sc.member, "PATCH", `${sc.base}/documents/${d.id}`, { linkedType: "decision" })).statusCode).toBe(422);
  });

  test("COR: o PMO corrige metadados do documento, nunca a versão", async () => {
    const sc = await simpleScenario();
    const d = (await upload(sc.member, `${sc.base}/documents`, { title: "Ata errada" }, txt("a.txt", "a"))).json();
    const fix = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "document", entityId: d.id, changes: { title: "Ata de 10/01" }, reason: "Título digitado errado no envio",
    });
    expect(fix.statusCode, fix.body).toBe(200);
    const state = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "document", entityId: d.id, changes: { current_version: 5 }, reason: "Tentativa de pular a versão",
    });
    expect(state.statusCode).toBe(422);
    const ver = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "document_version", entityId: d.versions[0].id, changes: { file_name: "x.txt" }, reason: "Tentativa de mudar a versão",
    });
    expect(ver.statusCode).toBe(422);
    const { rows } = await s.ownerQuery<{ file_name: string }>(sc.orgId, "select file_name from document_version where id = $1", [d.versions[0].id]);
    expect(rows[0]!.file_name).toBe("a.txt");
  });
});

describe("Gates com evidência (§4.1, §7.1)", () => {
  test("Gates nascem pendentes no Tradicional, são aprovados ao avançar e só avançam", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const gates = await req(sc.viewer, "GET", `${base}/gates`);
    expect(gates.map((g: { gate: string; status: string }) => [g.gate, g.status])).toEqual([
      ["g1", "approved"], ["g2", "approved"], ["g3", "pending"], ["g4", "pending"],
    ]);
    expect(gates[0].approvedBy).toBeTruthy();
    expect(gates[0].approvedAt).toBeTruthy();
    // No banco, gate aprovado não volta e não é apagado.
    await expect(s.ownerQuery(sc.orgId, "update gate set status = 'pending', approved_at = null where project_id = $1 and gate = 'g1'", [sc.projectId])).rejects.toThrow(/gate/);
    await expect(s.ownerQuery(sc.orgId, "delete from gate where project_id = $1 and gate = 'g1'", [sc.projectId])).rejects.toThrow(/gate/);
  });

  test("Evidência é opcional, acrescentada também depois do gate aprovado e nunca removida", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const d1 = (await upload(sc.member, `${base}/documents`, { title: "TAP assinado" }, txt("tap.txt", "tap"))).json();
    const d2 = (await upload(sc.member, `${base}/documents`, { title: "Ata do G1" }, txt("ata.txt", "ata"))).json();
    // G1 já aprovado sem evidência (não bloqueou); a evidência entra depois.
    const g1 = await req(sc.mgr, "POST", `${base}/gates/g1/evidence`, { documentIds: [d1.id] });
    expect(g1.evidence.map((e: { id: string }) => e.id)).toEqual([d1.id]);
    const again = await req(sc.pmo, "POST", `${base}/gates/g1/evidence`, { documentIds: [d1.id, d2.id] });
    expect(again.evidence.map((e: { id: string }) => e.id).sort()).toEqual([d1.id, d2.id].sort());
    expect(again.status).toBe("approved");
    // Membro e Leitor não anexam evidência (como avançar a fase: Gerente e PMO).
    for (const ck of [sc.member, sc.viewer]) {
      expect((await s.call(ck, "POST", `${base}/gates/g3/evidence`, { documentIds: [d1.id] })).statusCode).toBe(403);
    }
    // Documento de outro projeto não vira evidência.
    const other = await trd.planningScenario();
    const alien = (await upload(other.mgr, `/api/projects/${other.projectId}/documents`, { title: "Alheio" }, txt("x.txt", "x"))).json();
    expect((await s.call(sc.mgr, "POST", `${base}/gates/g3/evidence`, { documentIds: [alien.id] })).statusCode).toBe(422);
    // Projeto encerrado: a evidência ainda entra (G4); o documento novo não sobe.
    await s.ownerQuery(sc.orgId, "update project set status = 'closed', phase = 'closed' where id = $1", [sc.projectId]);
    const g4 = await req(sc.mgr, "POST", `${base}/gates/g4/evidence`, { documentIds: [d2.id] });
    expect(g4.evidence.map((e: { id: string }) => e.id)).toEqual([d2.id]);
    expect((await upload(sc.mgr, `${base}/documents`, { title: "Termo" }, txt("t.txt", "t"))).statusCode).toBe(422);
    // Remover pela lista é impossível no banco.
    await expect(s.ownerQuery(sc.orgId, "update gate set evidence_document_ids = '{}' where project_id = $1 and gate = 'g1'", [sc.projectId])).rejects.toThrow(/evidência/);
  });

  test("Documento vinculado a gate e decisão manual apontando o gate", async () => {
    const sc = await trd.planningScenario();
    const base = `/api/projects/${sc.projectId}`;
    const gates = await req(sc.mgr, "GET", `${base}/gates`);
    const g2 = gates.find((g: { gate: string }) => g.gate === "g2");
    const d = (await upload(sc.mgr, `${base}/documents`, { title: "Plano", linkedType: "gate", linkedId: g2.id }, txt("p.txt", "p"))).json();
    expect(d.linkedType).toBe("gate");
    const dec = await req(sc.mgr, "POST", `${base}/decisions`, { title: "Escopo do G2", decision: "Seguir", decidedOn: "2027-04-12", gateId: g2.id }, 201);
    expect(dec.gateId).toBe(g2.id);
    const alien = await trd.planningScenario();
    const ag = (await req(alien.mgr, "GET", `/api/projects/${alien.projectId}/gates`))[0];
    expect((await s.call(sc.mgr, "POST", `${base}/decisions`, { title: "x", decision: "y", decidedOn: "2027-04-12", gateId: ag.id })).statusCode).toBe(422);
  });

  test("Simples não tem gates", async () => {
    const sc = await simpleScenario();
    expect(await req(sc.mgr, "GET", `${sc.base}/gates`)).toEqual([]);
  });
});

describe("Anexo de despesa (pendência da fatia 5a)", () => {
  test("Gerente anexa comprovante à despesa; o anexo vira documento na pasta Despesas", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const today = await trd.orgToday(sc.orgId);
    const e = await req(sc.mgr, "POST", `${base}/expenses`, { spentOn: today, amount: 1200, category: "opex", description: "Licença" }, 201);
    const r = await upload(sc.mgr, `${base}/expenses/${e.id}/attachment`, {}, { name: "nf.pdf", type: "application/pdf", data: Buffer.from("%PDF-nf") });
    expect(r.statusCode, r.body).toBe(201);
    const [listed] = await req(sc.mgr, "GET", `${base}/expenses`);
    expect(listed.documentId).toBeTruthy();
    const docs = await req(sc.mgr, "GET", `${base}/documents`);
    const doc = docs.find((d: { id: string }) => d.id === listed.documentId);
    expect(doc).toMatchObject({ folder: "Despesas", linkedType: "expense", linkedId: e.id });
    // Novo comprovante = nova versão do mesmo documento (FER-05).
    await upload(sc.mgr, `${base}/expenses/${e.id}/attachment`, {}, { name: "nf2.pdf", type: "application/pdf", data: Buffer.from("%PDF-nf2") });
    const [again] = await req(sc.mgr, "GET", `${base}/expenses`);
    expect(again.documentId).toBe(listed.documentId);
    const doc2 = (await req(sc.mgr, "GET", `${base}/documents`)).find((d: { id: string }) => d.id === listed.documentId);
    expect(doc2.currentVersion).toBe(2);
    // Membro não anexa (despesas: Gerente e PMO).
    expect((await upload(sc.member, `${base}/expenses/${e.id}/attachment`, {}, txt("x.txt", "x"))).statusCode).toBe(403);
  });

  test("Despesa lançada já com documento do projeto", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const today = await trd.orgToday(sc.orgId);
    const d = (await upload(sc.mgr, `${base}/documents`, { title: "Nota fiscal" }, txt("nf.txt", "nf"))).json();
    const e = await req(sc.mgr, "POST", `${base}/expenses`, { spentOn: today, amount: 50, category: "opex", description: "Táxi", documentId: d.id }, 201);
    expect(e.documentId).toBe(d.id);
    const other = await simpleScenario();
    const alien = (await upload(other.member, `${other.base}/documents`, { title: "Alheio" }, txt("x.txt", "x"))).json();
    expect((await s.call(sc.mgr, "POST", `${base}/expenses`, { spentOn: today, amount: 50, category: "opex", description: "x", documentId: alien.id })).statusCode).toBe(422);
  });
});

describe("Project Model Canvas → rascunho do TAP (§7.3)", () => {
  const CANVAS = {
    justifications: "Sistema atual sem suporte",
    smartObjective: "ERP em produção até 30/06/2027",
    benefits: "Fechamento contábil em 3 dias",
    product: "ERP configurado",
    requirements: "Financeiro e compras",
    stakeholders: "Diretoria financeira",
    team: "TI e consultoria",
    assumptions: "Fornecedor contratado",
    deliverableGroups: "Configuração; Migração",
    constraints: "Orçamento do ano fiscal",
    risks: "Atraso do fornecedor",
    costs: "Licenças e consultoria",
    costEstimate: 300000,
    timeline: [{ name: "Go-live", date: "2027-06-30" }],
  };

  async function initiation() {
    const org = await s.newOrg(["pmo", "manager", "contributor", "viewer"]);
    const [pmoU, mgrU, sponsorU, viewerU] = org.list as [(typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0]];
    const mgr = await s.login(mgrU);
    const p = await req(mgr, "POST", "/api/projects", {
      code: `T-${org.tag}`, name: "ERP", type: "traditional", startDate: trd.START, sponsorPersonId: sponsorU.personId,
    }, 201);
    await req(mgr, "POST", `/api/projects/${p.id}/members`, { personId: viewerU.personId, role: "team_member" }, 201);
    return {
      ...org, base: `/api/projects/${p.id}`, projectId: p.id as string, mgr,
      pmo: await s.login(pmoU), sponsor: await s.login(sponsorU), viewer: await s.login(viewerU),
    };
  }

  test("Gerar TAP preenche só os campos vazios do rascunho, pelo mapa aprovado", async () => {
    const sc = await initiation();
    await req(sc.mgr, "PATCH", `${sc.base}/charter`, { objective: "Objetivo digitado no TAP" });
    // Bloco vazio pode vir como null (a tela manda assim).
    await req(sc.mgr, "PUT", `${sc.base}/canvas`, { justifications: "Rascunho", team: null, timeline: null, costEstimate: null });
    const saved = await req(sc.mgr, "PUT", `${sc.base}/canvas`, CANVAS);
    expect(saved.blocks).toMatchObject({ smartObjective: CANVAS.smartObjective, costEstimate: 300000 });
    const g = await req(sc.mgr, "POST", `${sc.base}/canvas/generate-charter`);
    expect(g.filled).not.toContain("objective");
    expect(g.filled).toEqual(expect.arrayContaining([
      "justification", "macroScope", "assumptions", "constraints", "keyMilestones", "estimatedBudget", "keyStakeholders", "successCriteria",
    ]));
    const c = await req(sc.mgr, "GET", `${sc.base}/charter`);
    expect(c.objective).toBe("Objetivo digitado no TAP");
    expect(c.justification).toBe(CANVAS.justifications);
    expect(c.successCriteria).toBe(CANVAS.benefits);
    expect(c.macroScope).toContain("ERP configurado");
    expect(c.macroScope).toContain("Financeiro e compras");
    expect(c.macroScope).toContain("Configuração; Migração");
    expect(c.keyStakeholders).toBe(CANVAS.stakeholders);
    expect(c.keyMilestones).toEqual(CANVAS.timeline);
    expect(Number(c.estimatedBudget)).toBe(300000);
    expect(c.approvedAt).toBeNull();
    // Gerar de novo não muda nada já preenchido.
    expect((await req(sc.mgr, "POST", `${sc.base}/canvas/generate-charter`)).filled).toEqual([]);
  });

  test("Gerar TAP é recusado com o TAP aprovado ou fora da Iniciação; Leitor não edita o Canvas", async () => {
    const sc = await initiation();
    expect((await s.call(sc.viewer, "PUT" as "PATCH", `${sc.base}/canvas`, CANVAS)).statusCode).toBe(403);
    expect((await req(sc.viewer, "GET", `${sc.base}/canvas`)).blocks).toEqual({});
    await req(sc.mgr, "PUT", `${sc.base}/canvas`, CANVAS);
    await req(sc.mgr, "PATCH", `${sc.base}/charter`, trd.FULL_CHARTER);
    await req(sc.sponsor, "POST", `${sc.base}/charter/approve`);
    const r = await s.call(sc.mgr, "POST", `${sc.base}/canvas/generate-charter`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-01");
    expect(r.json().missing.join(" ")).toMatch(/TAP em rascunho/);
    await req(sc.mgr, "POST", `${sc.base}/phase/advance`);
    // No Planejamento o Canvas fica somente leitura.
    expect((await s.call(sc.mgr, "PUT" as "PATCH", `${sc.base}/canvas`, CANVAS)).statusCode).toBe(422);
  });

  test("Simples: o Canvas é registro e vira o TAP na promoção (SIM-05)", async () => {
    const sc = await simpleScenario();
    await req(sc.member, "PUT", `${sc.base}/canvas`, CANVAS);
    expect((await s.call(sc.mgr, "POST", `${sc.base}/canvas/generate-charter`)).statusCode).toBe(422);
    const p = await s.call(sc.pmo, "POST", `${sc.base}/promote`, {
      sponsorPersonId: sc.memberU.personId, managerPersonId: sc.mgrU.personId, startDate: "2027-03-01",
    });
    expect(p.statusCode, p.body).toBe(200);
    const c = await req(sc.mgr, "GET", `${sc.base}/charter`);
    expect(c.objective).toBe(CANVAS.smartObjective);
    expect(c.justification).toBe(CANVAS.justifications);
    expect(c.keyMilestones).toEqual(CANVAS.timeline);
    // A promoção cria os quatro gates pendentes.
    const gates = await req(sc.mgr, "GET", `${sc.base}/gates`);
    expect(gates.map((g: { status: string }) => g.status)).toEqual(["pending", "pending", "pending", "pending"]);
  });
});
