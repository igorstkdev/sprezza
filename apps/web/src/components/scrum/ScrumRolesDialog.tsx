import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { scrumUrl, useScrumAction, type ScrumOverview } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField } from "../TextField";
import { useToast } from "../Toast";

/** Trocar PO ou SM (só PMO, com motivo). O servidor valida e audita. */
export function ScrumRolesDialog({ projectId, overview, onClose }: { projectId: string; overview: ScrumOverview; onClose: () => void }) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [po, setPo] = useState((overview.productOwner?.personId ?? ""));
  const [sm, setSm] = useState((overview.scrumMaster?.personId ?? ""));
  const [reason, setReason] = useState("");
  const opts = (persons.data ?? []).map((p) => ({ value: p.id, label: p.name }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      api("POST", `${scrumUrl(projectId)}/roles`, {
        ...(po && po !== (overview.productOwner?.personId ?? "") ? { productOwnerPersonId: po } : {}),
        ...(sm && sm !== (overview.scrumMaster?.personId ?? "") ? { scrumMasterPersonId: sm } : {}),
        reason,
      }),
    );
    if (r.ok) {
      toast(t.scrum.rolesDone);
      onClose();
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.scrum.rolesTitle} description={t.scrum.rolesHint} width={480}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField label={t.scrum.productOwner} value={po} onChange={(e) => setPo(e.target.value)} options={opts} />
        <SelectField label={t.scrum.scrumMaster} value={sm} onChange={(e) => setSm(e.target.value)} options={opts} />
        <TextAreaField label={t.scrum.rolesReason} value={reason} onChange={(e) => setReason(e.target.value)} required />
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.cancel}</Button>
          <Button variant="primary" type="submit" disabled={act.busy}>
            {t.scrum.rolesConfirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
