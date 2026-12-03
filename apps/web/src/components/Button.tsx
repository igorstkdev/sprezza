import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border font-medium cursor-pointer " +
  "transition-colors duration-150 ease-out disabled:opacity-45 disabled:cursor-not-allowed";
const sizes = { md: "h-10 px-4 text-body", sm: "h-8 px-3 text-label" };
const variants: Record<Variant, string> = {
  primary: "bg-accent text-on-accent border-accent hover:enabled:bg-accent-hover hover:enabled:border-accent-hover",
  secondary: "bg-surface text-text border-border-strong hover:enabled:bg-surface-muted",
  ghost: "bg-transparent text-text border-transparent hover:enabled:bg-surface-muted",
  danger: "bg-surface text-critical border-critical hover:enabled:bg-critical-soft",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "md" | "sm" }) {
  return <button type={type} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...rest} />;
}
