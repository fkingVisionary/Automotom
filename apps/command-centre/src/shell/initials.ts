/**
 * Up to two capital letters for a name, for the small disc beside it: the
 * first letter of the first word and of the last. A name of one word gives
 * one letter, and a name with no letter at all gives none.
 */
export function initials(name: string): string {
  const words = name.split(/\s+/u).filter((word) => /\p{L}/u.test(word));
  const first = words[0];
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return [first, last]
    .map((word) =>
      word === undefined ? "" : (Array.from(word).find((char) => /\p{L}/u.test(char)) ?? ""),
    )
    .join("")
    .toLocaleUpperCase("en");
}
