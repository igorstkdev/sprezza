import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asRuleError } from "../lib/format";
import { t } from "../i18n/pt-BR";
import type { Person } from "../pages/PersonsPage";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { SelectField, TextField } from "./TextField";
import { BlockedPanel } from "./BlockedPanel";
import { useToast } from "./Toast";

/** Simples → Tradicional. O servidor valida; ao concluir, a tela recarrega como Tradicional. */
export function PromoteDialog({ projectId, startDate, onClose }: { projectId: string; startDate: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [sponsor, setSponsor] = useState("");
  const [manager, setManager] = useState("");
  const [start, setStart] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const opts = [{ value: "", label: t.newProject.chooseSponsor }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", `/api/projects/${projectId}/promote`, {
        sponsorPersonId: sponsor,
        managerPersonId: manager,
        ...(!startDate && start ? { startDate: start } : {}),
      });
      toast(t.promote.done);
      await qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["tasks", projectId] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.promote.title} width={480}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex gap-2.5 items-start bg-warn-soft text-text border border-border rounded-md px-3 py-2.5">
          <TriangleAlert size={16} strokeWidth={1.5} aria-hidden className="text-warn mt-0.5 shrink-0" />
          <span>{t.promote.warning}</span>
        </div>
        <SelectField label={t.newProject.sponsor} value={sponsor} onChange={(e) => setSponsor(e.target.value)} required options={opts} />
        <SelectField
          label={t.newProject.manager}
          value={manager}
          onChange={(e) => setManager(e.target.value)}
          required
          options={[{ value: "", label: t.newProject.chooseManager }, ...opts.slice(1)]}
        />
        {!startDate && <TextField label={t.newProject.startDate} type="date" value={start} onChange={(e) => setStart(e.target.value)} required />}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.promote.confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
