import { sql, type SQL } from "drizzle-orm";

/** "2027-01-10" → "10/01/2027" (mensagens de recusa em português). */
export function brDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** Lista de uuids como literal de array do Postgres (o driver expandiria um array JS em tupla). */
export function pgUuidArray(ids: string[]): string {
  return `{${ids.join(",")}}`;
}

/** text[] sem depender da expansão de arrays do Drizzle. */
export const textArray = (v: readonly string[] | null | undefined): SQL =>
  sql`array(select jsonb_array_elements_text(${JSON.stringify(v ?? [])}::jsonb))`;
