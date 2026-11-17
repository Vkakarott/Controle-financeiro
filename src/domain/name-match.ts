// Matching names typed in a conversation ("wifi", "Wi-Fi", "WI FI") against stored ones.

// Lowercase, no accents, punctuation turned into spaces, single spaces.
export function normalizeName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Same as normalizeName, but without spaces: "wi fi" and "wifi" become equal.
const compact = (text: string): string => normalizeName(text).replace(/ /g, "");

// Whether two names are the same once case, accents, spaces and punctuation are ignored.
export function sameName(a: string, b: string): boolean {
  const left = compact(a);
  return left !== "" && left === compact(b);
}

export type NameMatch<T> = { kind: "one"; item: T } | { kind: "many"; items: T[] } | { kind: "none" };

function pick<T>(items: T[]): NameMatch<T> | null {
  if (items.length === 1) return { kind: "one", item: items[0] };
  return items.length > 1 ? { kind: "many", items } : null;
}

// Exact (normalized) names win; otherwise every word of the query must appear in the name.
// More than one result is never resolved by guessing: the caller gets all of them.
export function matchByName<T>(items: readonly T[], query: string, nameOf: (item: T) => string): NameMatch<T> {
  const wanted = compact(query);
  if (wanted === "") return { kind: "none" };
  const exact = pick(items.filter((item) => compact(nameOf(item)) === wanted));
  if (exact) return exact;

  const words = normalizeName(query).split(" ");
  const partial = items.filter((item) => {
    const name = normalizeName(nameOf(item));
    const joined = name.replace(/ /g, "");
    return words.every((word) => name.includes(word) || joined.includes(word));
  });
  return pick(partial) ?? { kind: "none" };
}
