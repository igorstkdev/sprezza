// Fatia 10 — funções puras das automações e notificações: catálogo (AUT-02),
// cadeia (AUT-04), relógio do status report e cifra da senha do SMTP.
import { describe, expect, test } from "vitest";
import { APPROVAL_KINDS, AUTOMATION_MAX_DEPTH, automationConfigProblems, chainVerdict, isApprovalKind } from "@sprezza/shared";
import { dueSoonUntil, isoWeekKey, statusReportDue } from "../src/lib/notify-time.js";
import { decryptSecret, encryptSecret } from "../src/lib/secret.js";

describe("AUT-02 catálogo de ações por tipo de projeto", () => {
  test("AUT-02 Scrum, Tradicional e Híbrido recusam mudar status; aceitam notificar, criar, atribuir e etiquetar", () => {
    for (const type of ["scrum", "traditional", "hybrid"] as const) {
      expect(automationConfigProblems(type, [{ kind: "set_status" }])).toHaveLength(1);
      expect(automationConfigProblems(type, [{ kind: "notify" }, { kind: "create_task" }, { kind: "assign" }, { kind: "tag" }])).toEqual([]);
    }
  });

  test("AUT-02 o Simples aceita mudar status", () => {
    expect(automationConfigProblems("simple", [{ kind: "set_status" }])).toEqual([]);
  });

  test("AUT-02 ação fora do catálogo é recusada em qualquer tipo", () => {
    expect(automationConfigProblems("simple", [{ kind: "open_retro" }])).toHaveLength(1);
    expect(automationConfigProblems("scrum", [{ kind: "open_retro" }])).toHaveLength(1);
  });
});

describe("AUT-04 cadeia de automações", () => {
  test("AUT-04 a mesma automação de novo na cadeia é ciclo", () => {
    expect(chainVerdict(["a", "b"], "a")).toBe("cycle");
  });

  test("AUT-04 até 3 níveis roda; o 4º é interrompido", () => {
    expect(AUTOMATION_MAX_DEPTH).toBe(3);
    expect(chainVerdict([], "a")).toBe("run");
    expect(chainVerdict(["a", "b"], "c")).toBe("run");
    expect(chainVerdict(["a", "b", "c"], "d")).toBe("too_deep");
  });
});

describe("AUT-05 aprovações travadas", () => {
  test("AUT-05 só CR e gate aguardando aprovação são de aprovação", () => {
    expect([...APPROVAL_KINDS].sort()).toEqual(["cr_approval", "gate_approval"]);
    expect(isApprovalKind("risk_critical")).toBe(false);
    expect(isApprovalKind("issue_critical_overdue")).toBe(false);
  });
});

describe("§9.2 relógio dos avisos", () => {
  test("§9.2 status report: segunda a partir das 8h; antes, não; outro dia, não", () => {
    expect(statusReportDue("2026-12-14", 7)).toBe(false); // segunda, 7h
    expect(statusReportDue("2026-12-14", 8)).toBe(true);
    expect(statusReportDue("2026-12-14", 17)).toBe(true);
    expect(statusReportDue("2026-12-15", 9)).toBe(false); // terça
  });

  test("§9.2 a semana ISO identifica o relatório (um por semana)", () => {
    expect(isoWeekKey("2026-12-14")).toBe("2026-W51");
    expect(isoWeekKey("2026-12-20")).toBe("2026-W51");
    expect(isoWeekKey("2027-01-04")).toBe("2027-W01");
    expect(isoWeekKey("2027-01-01")).toBe("2026-W53");
  });

  test("§9.2 prazo em X dias corridos", () => {
    expect(dueSoonUntil("2026-12-30", 2)).toBe("2027-01-01");
  });
});

describe("SMTP: senha cifrada", () => {
  test("a senha cifrada volta igual e não aparece em claro", () => {
    const key = "a".repeat(64);
    const enc = encryptSecret("segredo-do-smtp", key);
    expect(enc).not.toContain("segredo");
    expect(decryptSecret(enc, key)).toBe("segredo-do-smtp");
    expect(encryptSecret("segredo-do-smtp", key)).not.toBe(enc);
    expect(() => decryptSecret(enc, "b".repeat(64))).toThrow();
  });
});
