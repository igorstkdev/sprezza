// Método do caminho crítico (CPM), puro: sem banco e sem datas.
// Unidade = índice de dia útil. O dia 0 é o primeiro dia útil do projeto;
// o término é exclusivo (uma tarefa de 3 dias que começa no dia 0 termina no 3).
// Conferido pelos gabaritos G1, G1.1 e G1.2 (docs/spec/14-gabaritos-de-teste.md).

export type DependencyType = "fs" | "ss" | "ff" | "sf";

export interface CpmTask {
  id: string;
  /** Duração em dias úteis, inteira e ≥ 0. Marco = 0. */
  duration: number;
}

export interface CpmDependency {
  predecessor: string;
  successor: string;
  type: DependencyType;
  /** Defasagem em dias úteis; pode ser negativa. */
  lag: number;
}

export interface CpmTaskResult {
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  critical: boolean;
}

export type CpmOutcome =
  | {
      ok: true;
      /** Duração do projeto = maior término cedo. */
      projectDuration: number;
      results: Map<string, CpmTaskResult>;
      /** Ordem topológica estável (desempate pela ordem de entrada). */
      order: string[];
      /** Tarefas críticas ordenadas por início cedo (e ordem topológica). */
      criticalPath: string[];
    }
  | {
      ok: false;
      /** Tarefas que formam um ciclo, na ordem das setas, sem repetir a primeira. */
      cycle: string[];
    };

/**
 * TRD-07: passagem de ida e de volta e folga total.
 * TRD-08: dependência circular devolve `ok: false` com o ciclo.
 * Dependências que citam tarefa fora da lista são ignoradas.
 */
export function computeCpm(tasks: readonly CpmTask[], deps: readonly CpmDependency[]): CpmOutcome {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const valid = deps.filter((d) => byId.has(d.predecessor) && byId.has(d.successor));
  const order = topologicalOrder(tasks, valid);
  if (!order) return { ok: false, cycle: findCycle(tasks, valid) ?? [] };

  const preds = new Map<string, CpmDependency[]>();
  const succs = new Map<string, CpmDependency[]>();
  for (const t of tasks) {
    preds.set(t.id, []);
    succs.set(t.id, []);
  }
  for (const d of valid) {
    preds.get(d.successor)!.push(d);
    succs.get(d.predecessor)!.push(d);
  }

  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of order) {
    const dur = byId.get(id)!.duration;
    let start = 0; // nunca antes do início do projeto
    for (const d of preds.get(id)!) {
      const pEs = es.get(d.predecessor)!;
      const pEf = ef.get(d.predecessor)!;
      let s: number;
      switch (d.type) {
        case "fs":
          s = pEf + d.lag;
          break;
        case "ss":
          s = pEs + d.lag;
          break;
        case "ff":
          s = pEf + d.lag - dur;
          break;
        case "sf":
          s = pEs + d.lag - dur;
          break;
      }
      if (s > start) start = s;
    }
    es.set(id, start);
    ef.set(id, start + dur);
  }

  let projectDuration = 0;
  for (const v of ef.values()) if (v > projectDuration) projectDuration = v;

  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i]!;
    const dur = byId.get(id)!.duration;
    let finish = projectDuration;
    for (const d of succs.get(id)!) {
      const sLs = ls.get(d.successor)!;
      const sLf = lf.get(d.successor)!;
      let f: number;
      switch (d.type) {
        case "fs":
          f = sLs - d.lag;
          break;
        case "ss":
          f = sLs - d.lag + dur;
          break;
        case "ff":
          f = sLf - d.lag;
          break;
        case "sf":
          f = sLf - d.lag + dur;
          break;
      }
      if (f < finish) finish = f;
    }
    lf.set(id, finish);
    ls.set(id, finish - dur);
  }

  const results = new Map<string, CpmTaskResult>();
  for (const id of order) {
    const totalFloat = ls.get(id)! - es.get(id)!;
    results.set(id, {
      earlyStart: es.get(id)!,
      earlyFinish: ef.get(id)!,
      lateStart: ls.get(id)!,
      lateFinish: lf.get(id)!,
      totalFloat,
      critical: totalFloat <= 0,
    });
  }
  const position = new Map(order.map((id, i) => [id, i]));
  const criticalPath = order
    .filter((id) => results.get(id)!.critical)
    .sort((a, b) => es.get(a)! - es.get(b)! || position.get(a)! - position.get(b)!);

  return { ok: true, projectDuration, results, order, criticalPath };
}

/** Kahn com desempate pela ordem de entrada; `null` se houver ciclo. */
function topologicalOrder(tasks: readonly CpmTask[], deps: readonly CpmDependency[]): string[] | null {
  const indeg = new Map(tasks.map((t) => [t.id, 0]));
  const out = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
  for (const d of deps) {
    indeg.set(d.successor, indeg.get(d.successor)! + 1);
    out.get(d.predecessor)!.push(d.successor);
  }
  const index = new Map(tasks.map((t, i) => [t.id, i]));
  const ready = tasks.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
  const order: string[] = [];
  while (ready.length) {
    ready.sort((a, b) => index.get(a)! - index.get(b)!);
    const id = ready.shift()!;
    order.push(id);
    for (const s of out.get(id)!) {
      const n = indeg.get(s)! - 1;
      indeg.set(s, n);
      if (n === 0) ready.push(s);
    }
  }
  return order.length === tasks.length ? order : null;
}

/** Um ciclo qualquer (busca em profundidade), ou `null`. */
export function findCycle(tasks: readonly CpmTask[], deps: readonly CpmDependency[]): string[] | null {
  const out = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
  for (const d of deps) out.get(d.predecessor)?.push(d.successor);
  const state = new Map<string, 1 | 2>(); // 1 = na pilha, 2 = visitado
  const stack: string[] = [];

  function visit(id: string): string[] | null {
    state.set(id, 1);
    stack.push(id);
    for (const next of out.get(id) ?? []) {
      const st = state.get(next);
      if (st === 1) return stack.slice(stack.indexOf(next));
      if (st === undefined) {
        const c = visit(next);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  }

  for (const t of tasks) {
    if (!state.has(t.id)) {
      const c = visit(t.id);
      if (c) return c;
    }
  }
  return null;
}
