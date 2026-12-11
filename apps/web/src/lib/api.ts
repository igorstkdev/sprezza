// Cliente da API. Toda recusa chega como { code, message, missing } (RuleErrorBody).
import type { RuleErrorBody } from "@sprezza/shared";

export const MAINTENANCE_EVENT = "sprezza:maintenance";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: RuleErrorBody,
  ) {
    super(body.message);
  }
}

/** Envio multipart (arquivos). Sem content-type: o navegador define o boundary. */
export function apiUpload<T>(method: string, url: string, form: FormData): Promise<T> {
  return api<T>(method, url, form);
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: body === undefined || isForm ? {} : { "content-type": "application/json" },
    body: body === undefined ? null : isForm ? body : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 503 && (data as { code?: string }).code === "INS-05" && typeof window !== "undefined") {
      window.dispatchEvent(new Event(MAINTENANCE_EVENT));
    }
    const b = data as Partial<RuleErrorBody>;
    throw new ApiError(res.status, {
      code: b.code ?? "VALIDATION",
      message: b.message ?? "Erro inesperado.",
      missing: b.missing ?? [],
    });
  }
  return data as T;
}
