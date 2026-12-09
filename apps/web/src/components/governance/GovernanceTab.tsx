import { useState } from "react";
import type { ProjectType } from "@sprezza/shared";
import { t } from "../../i18n/pt-BR";
import { DecisionsTab } from "./DecisionsTab";
import { DocumentsTab } from "./DocumentsTab";
import { IssuesTab } from "./IssuesTab";
import { LessonsTab } from "./LessonsTab";
import { RisksTab } from "./RisksTab";
import { StakeholdersTab } from "./StakeholdersTab";

type Sub = "risks" | "issues" | "decisions" | "documents" | "stakeholders" | "lessons";
const SUBS: Sub[] = ["risks", "issues", "decisions", "documents", "stakeholders", "lessons"];

/** Aba Governança (todos os tipos de projeto): Riscos · Issues · Decisões · Partes interessadas · Lições. */
export function GovernanceTab({ projectId, projectType }: { projectId: string; projectType: ProjectType }) {
  const [sub, setSub] = useState<Sub>("risks");
  return (
    <>
      <div role="tablist" aria-label={t.gov.tabsLabel} className="flex flex-wrap gap-1 border-b border-border">
        {SUBS.map((k, i) => (
          <button
            key={k}
            id={`gtab-${k}`}
            type="button"
            role="tab"
            aria-selected={sub === k}
            aria-controls={`gpanel-${k}`}
            tabIndex={sub === k ? 0 : -1}
            onClick={() => setSub(k)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!d) return;
              const next = SUBS[(i + d + SUBS.length) % SUBS.length]!;
              setSub(next);
              document.getElementById(`gtab-${next}`)?.focus();
            }}
            className="h-9 px-3.5 -mb-px bg-transparent border-0 border-b-2 border-transparent text-label text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
          >
            {t.gov.tabs[k]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`gpanel-${sub}`} aria-labelledby={`gtab-${sub}`} className="flex flex-col gap-6">
        {sub === "risks" && <RisksTab projectId={projectId} projectType={projectType} />}
        {sub === "issues" && <IssuesTab projectId={projectId} projectType={projectType} />}
        {sub === "decisions" && <DecisionsTab projectId={projectId} />}
        {sub === "documents" && <DocumentsTab projectId={projectId} projectType={projectType} />}
        {sub === "stakeholders" && <StakeholdersTab projectId={projectId} />}
        {sub === "lessons" && <LessonsTab projectId={projectId} />}
      </div>
    </>
  );
}
