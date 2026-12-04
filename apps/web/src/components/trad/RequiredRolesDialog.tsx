import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useRefreshTrad } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField } from "../TextField";
import { BlockedPanel } from "../BlockedPanel";
import { useToast } from "../Toast";

/** Trocar patrocinador ou gerente (só PMO, com motivo). O servidor valida e audita. */
export function RequiredRolesDialog({
  projectId,
  sponsorPersonId,
  managerPersonId,
  onClose,
}: {
  projectId: string;
  sponsorPersonId: string | null;
  managerPersonId: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const refresh = useRefreshTrad(projectId);
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [sponsor, setSponsor] = useState(sponsorPersonId ?? "");
  const [manager, setManager] = useState(managerPersonId ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const opts = (persons.data ?? []).map((p) => ({ value: p.id, label: p.name }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", `/api/projects/${projectId}/required-roles`, {
        ...(sponsor && sponsor !== sponsorPersonId ? { sponsorPersonId: sponsor } : {}),
        ...(manager && manager !== managerPersonId ? { managerPersonId: manager } : {}),
        reason,
      });
      toast(t.requiredRoles.done);
      refresh();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.requiredRoles.title} description={t.requiredRoles.hint} width={480}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField label={t.newProject.sponsor} value={sponsor} onChange={(e) => setSponsor(e.target.value)} required options={opts} />
        <SelectField label={t.newProject.manager} value={manager} onChange={(e) => setManager(e.target.value)} required options={opts} />
        <TextAreaField label={t.requiredRoles.reason} value={reason} onChange={(e) => setReason(e.target.value)} required />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.requiredRoles.confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
