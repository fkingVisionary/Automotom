import type { Tone } from "../status/model.js";

/** A status as a coloured badge. The label carries the meaning; the colour only repeats it. */
export function StatusBadge({ tone, label }: { readonly tone: Tone; readonly label: string }) {
  return <span className={`badge badge--${tone}`}>{label}</span>;
}
