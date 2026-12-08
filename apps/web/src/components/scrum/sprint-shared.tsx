import { todayIso } from "../../lib/format";
import type { ScrumOverview, SprintDetail } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { TextAreaField, TextField } from "../TextField";

/** O que toda visão da sprint recebe. Avisos (SCR-17, SCR-20) sobem para o WarningPanel da aba. */
export interface SprintViewProps {
  projectId: string;
  overview: ScrumOverview;
  detail: SprintDetail;
  setWarnings: (w: string[]) => void;
  goImpediments: () => void;
}

export interface EventForm {
  heldOn: string;
  duration: string;
  notes: string;
}
export const newEventForm = (duration = ""): EventForm => ({ heldOn: todayIso(), duration, notes: "" });
export const eventBody = (f: EventForm) => ({
  heldOn: f.heldOn,
  durationMinutes: Number(f.duration),
  ...(f.notes.trim() ? { notes: f.notes } : {}),
});

/** Data, duração e anotações de um evento da sprint (o servidor confere o timebox: SCR-20). */
export function EventFields({ form, onChange, notes = true }: { form: EventForm; onChange: (f: EventForm) => void; notes?: boolean }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <TextField label={t.scrum.heldOn} type="date" value={form.heldOn} onChange={(e) => onChange({ ...form, heldOn: e.target.value })} required />
        <TextField
          label={t.scrum.duration}
          type="number"
          min="1"
          step="1"
          value={form.duration}
          onChange={(e) => onChange({ ...form, duration: e.target.value })}
          required
        />
      </div>
      {notes && <TextAreaField label={t.scrum.notes} value={form.notes} onChange={(e) => onChange({ ...form, notes: e.target.value })} />}
    </>
  );
}

export const cardCls = "bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3";
