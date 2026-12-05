import { useState } from "react";
import { RACI_LETTERS, type RaciLetter, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useCanEditPlan, useRaci, useRefreshTrad } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { BlockedPanel } from "../BlockedPanel";
import { StatusPill } from "../StatusPill";

const select =
  "h-8 w-16 px-1.5 rounded-sm border border-border-strong bg-surface text-label text-text text-center num transition-colors duration-150 ease-out " +
  "focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft disabled:opacity-60";

/** Matriz RACI: linhas = entregas, colunas = pessoas. A regra do "A" único é do servidor (TRD-03). */
export function RaciTab({ projectId }: { projectId: string }) {
  const q = useRaci(projectId);
  const refresh = useRefreshTrad(projectId);
  const canEdit = useCanEditPlan(projectId);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  // Muda a cada recusa para devolver o seletor ao valor gravado.
  const [version, setVersion] = useState(0);

  async function set(wbsNodeId: string, personId: string, letter: RaciLetter | null) {
    try {
      await api("POST", `/api/projects/${projectId}/raci`, { wbsNodeId, personId, letter });
      setError(null);
    } catch (e) {
      setError(asRuleError(e));
      setVersion((v) => v + 1);
    }
    refresh();
  }

  const d = q.data;
  return (
    <>
      <h2 className="m-0 text-subtitle">{t.trad.raci.title}</h2>
      <p className="m-0 text-caption text-text-muted">{t.trad.raci.hint}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {d && d.deliverables.length === 0 && (
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.trad.raci.noDeliverables}</p>
      )}
      {d && d.deliverables.length > 0 && d.people.length === 0 && (
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.trad.raci.noPeople}</p>
      )}
      {d && d.deliverables.length > 0 && d.people.length > 0 && (
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full border-separate border-spacing-0" aria-label={t.trad.raci.title}>
            <thead>
              <tr>
                <th className="text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border">{t.trad.raci.deliverable}</th>
                {d.people.map((p) => (
                  <th key={p.id} className="text-center text-caption font-medium text-text-muted bg-surface-muted px-2 py-2 border-b border-border">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.deliverables.map((x) => {
                const as = x.cells.filter((c) => c.letter === "a").length;
                const bad = as !== 1;
                return (
                  <tr key={x.id} data-testid="raci-row" data-gap={bad ? "true" : "false"} className={bad ? "bg-warn-soft" : ""}>
                    <th scope="row" className="text-left font-normal px-3 py-1.5 border-b border-border text-label">
                      <span className="flex flex-wrap items-center gap-2">
                        <span>
                          <span className="num text-text-muted mr-2">{x.code}</span>
                          {x.name}
                        </span>
                        {bad && <StatusPill tone="warn">{as === 0 ? t.trad.raci.missingA : t.trad.raci.manyA}</StatusPill>}
                      </span>
                    </th>
                    {d.people.map((p) => {
                      const cur = x.cells.find((c) => c.personId === p.id)?.letter ?? "";
                      return (
                        <td key={p.id} className="px-2 py-1 border-b border-border text-center">
                          <select
                            key={`${x.id}-${p.id}-${cur}-${version}`}
                            className={select}
                            aria-label={t.trad.raci.cell(p.name, `${x.code} ${x.name}`)}
                            defaultValue={cur}
                            disabled={!canEdit}
                            onChange={(e) => void set(x.id, p.id, (e.target.value || null) as RaciLetter | null)}
                          >
                            <option value="">{t.trad.raci.none}</option>
                            {RACI_LETTERS.map((l) => (
                              <option key={l} value={l}>
                                {t.trad.raci.letters[l]}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ul className="m-0 p-0 list-none flex flex-wrap gap-x-6 gap-y-1 text-caption text-text-muted">
        {RACI_LETTERS.map((l) => (
          <li key={l}>{t.trad.raci.legend[l]}</li>
        ))}
      </ul>
    </>
  );
}
