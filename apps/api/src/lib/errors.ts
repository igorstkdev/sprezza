import type { RuleErrorBody } from "@sprezza/shared";

/** Recusa de regra: vira { code, message, missing } na resposta (CLAUDE.md, princípio 7). */
export class RuleError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: RuleErrorBody["code"],
    message: string,
    public readonly missing: string[] = [],
  ) {
    super(message);
  }

  toBody(): RuleErrorBody {
    return { code: this.code, message: this.message, missing: this.missing };
  }
}

export const notFound = (what = "Registro") =>
  new RuleError(404, "NOT_FOUND", `${what} não encontrado.`, []);
