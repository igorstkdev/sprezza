import type { Theme } from "@sprezza/shared";

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("sprezza-theme", theme);
}

export function initialTheme(): Theme {
  const v = localStorage.getItem("sprezza-theme");
  return v === "light" || v === "dark" || v === "system" ? v : "system";
}
