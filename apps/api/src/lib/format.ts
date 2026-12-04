/** "2027-01-10" → "10/01/2027" (mensagens de recusa em português). */
export function brDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
