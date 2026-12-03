// Log de acesso (login, falha, bloqueio, logout), separado do log técnico e da
// auditoria funcional (§11.3). Arquivo JSON por linha.
import pino, { type Logger } from "pino";

export type AccessLog = Pick<Logger, "info">;

export function createAccessLog(path: string | undefined): AccessLog {
  if (!path) return { info: () => {} } as unknown as AccessLog;
  return pino(
    { base: null, timestamp: pino.stdTimeFunctions.isoTime },
    pino.destination({ dest: path, mkdir: true, sync: false }),
  );
}
