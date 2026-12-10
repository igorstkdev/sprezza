// Fatia 10: o que uma escrita de tarefa dispara — aviso "atribuída a mim"
// (§9.2) e os gatilhos do motor de automações (task_created, task_completed).
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client.js";
import { emitAutomationEvent } from "./automation-events.js";
import { notifyAssigned } from "./notification-service.js";

export interface TaskSnapshot {
  responsible: string | null;
  status: string;
}

export async function taskSnapshot(tx: Tx, taskId: string): Promise<TaskSnapshot | null> {
  const r = await tx.execute<TaskSnapshot & Record<string, unknown>>(
    sql`select responsible_person_id as responsible, status::text as status from task where id = ${taskId}`,
  );
  return r.rows[0] ?? null;
}

/** Depois de criar (before = null) ou alterar a tarefa. */
export async function afterTaskWrite(tx: Tx, projectId: string, taskId: string, before: TaskSnapshot | null): Promise<void> {
  const r = await tx.execute<{ name: string; code: string; responsible: string | null; status: string } & Record<string, unknown>>(
    sql`select name, code, responsible_person_id as responsible, status::text as status from task where id = ${taskId}`,
  );
  const t = r.rows[0];
  if (!t) return;
  if (t.responsible && t.responsible !== before?.responsible) {
    await notifyAssigned(tx, { projectId, entityType: "task", entityId: taskId, personId: t.responsible, title: `Tarefa ${t.code} ${t.name} atribuída a você` });
  }
  if (!before) await emitAutomationEvent(tx, { projectId, kind: "task_created", entityType: "task", entityId: taskId, name: t.name });
  if (t.status === "completed" && before && before.status !== "completed") {
    await emitAutomationEvent(tx, { projectId, kind: "task_completed", entityType: "task", entityId: taskId, name: t.name });
  }
}
