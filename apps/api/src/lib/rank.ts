// Ordenação manual por texto (LexoRank simplificado, §13 regra 7): reordenar
// muda só a linha movida. Dígitos base 36; nenhum rank termina em "0", então
// sempre existe um valor entre dois ranks.
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;

const digit = (s: string, i: number) => DIGITS.indexOf(s[i]!);

/** Rank estritamente entre `a` e `b` (null = sem limite daquele lado). Exige a < b. */
export function rankBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) throw new Error(`rank fora de ordem: ${a} >= ${b}`);
  let out = "";
  let upper = b;
  for (let i = 0; ; i++) {
    const lo = a !== null && i < a.length ? digit(a, i) : 0;
    const hi = upper !== null && i < upper.length ? digit(upper, i) : BASE;
    if (hi - lo > 1) return out + DIGITS[Math.floor((lo + hi) / 2)];
    out += DIGITS[lo];
    // Com o prefixo já abaixo de b, b deixa de limitar as casas seguintes.
    if (hi - lo === 1) upper = null;
  }
}

/** Próximo rank depois de `a`, o mais curto possível (inserir no fim da lista). */
export function rankAfter(a: string | null): string {
  if (a === null || a === "") return "i";
  for (let len = 1; len <= a.length; len++) {
    const d = digit(a, len - 1);
    if (d < BASE - 1) {
      const candidate = a.slice(0, len - 1) + DIGITS[d + 1];
      if (candidate > a) return candidate;
    }
  }
  // Todas as casas já no máximo ("z", "zz"…): uma casa a mais, começando do menor dígito útil.
  return a + DIGITS[1];
}
