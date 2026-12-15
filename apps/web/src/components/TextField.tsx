import { useId, type InputHTMLAttributes } from "react";

export function TextField({
  label,
  hint,
  error,
  required,
  className = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null }) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-label">
        {label}
        {required && <span aria-hidden className="text-critical ml-0.5">*</span>}
      </label>
      <input
        id={id}
        required={required}
        aria-invalid={!!error}
        aria-describedby={hint || error ? `${id}-hint` : undefined}
        className={
          "h-10 px-3 rounded-md border bg-surface text-text transition-colors duration-150 ease-out " +
          "focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft " +
          (error ? "border-critical" : "border-border-strong")
        }
        {...rest}
      />
      {(error || hint) && (
        <span id={`${id}-hint`} className={`text-caption ${error ? "text-critical" : "text-text-muted"}`}>
          {error || hint}
        </span>
      )}
    </div>
  );
}

export function TextAreaField({
  label,
  className = "",
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        className={
          "px-3 py-2 rounded-md border border-border-strong bg-surface text-text transition-colors duration-150 ease-out resize-y " +
          "focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft read-only:bg-surface-muted"
        }
        {...rest}
      />
    </div>
  );
}

export function SelectField({
  label,
  options,
  hint,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      <select
        id={id}
        className="h-10 px-3 rounded-md border border-border-strong bg-surface text-text focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft"
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && <span className="text-caption text-text-muted">{hint}</span>}
    </div>
  );
}
