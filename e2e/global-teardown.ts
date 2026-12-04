// No Windows o Playwright sobe cada webServer via cmd.exe e, no fim, encerra só o
// cmd: o node de baixo (API e Vite) fica vivo e o `pnpm test:e2e` não termina.
// Aqui encerramos, pela porta, o que o e2e subiu (só as portas do e2e).
import { execSync } from "node:child_process";
import { join } from "node:path";
import { API_PORT, WEB_PORT } from "./env";

export default function globalTeardown() {
  if (process.platform !== "win32") return;
  // Caminho absoluto: nesta máquina o PATH de sistema não inclui System32.
  const sys32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const ports = [API_PORT, WEB_PORT].map((p) => `:${p}`);
  const pids = new Set<string>();
  for (const line of execSync(`"${join(sys32, "netstat.exe")}" -ano -p tcp`, { encoding: "utf8" }).split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    // Proto  Endereço local  Endereço externo  Estado  PID
    if (cols.length === 5 && cols[0] === "TCP" && ports.some((p) => cols[1]!.endsWith(p)) && cols[4] !== "0") {
      if (/LISTEN/i.test(cols[3]!) || cols[2]!.endsWith(":0")) pids.add(cols[4]!);
    }
  }
  for (const pid of pids) {
    try {
      execSync(`"${join(sys32, "taskkill.exe")}" /PID ${pid} /T /F`, { stdio: "ignore" });
    } catch {
      // já encerrado
    }
  }
}
