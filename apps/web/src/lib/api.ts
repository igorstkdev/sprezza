// Cliente da API. Toda recusa chega como { code, message, missing } (RuleErrorBody).
import type { RuleErrorBody } from "@sprezza/shared";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: RuleErrorBody,
  ) {
    super(body.message);
  }
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const b = data as Partial<RuleErrorBody>;
    throw new ApiError(res.status, {
      code: b.code ?? "VALIDATION",
      message: b.message ?? "Erro inesperado.",
      missing: b.missing ?? [],
    });
  }
  return data as T;
}
