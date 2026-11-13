import { FINDINGS } from "../../src/findings.ts";
const by = new Map<string, string[]>();
for (const f of FINDINGS) by.set(f.status, [...(by.get(f.status) ?? []), f.id]);
for (const [k, v] of by) console.log(k, v.length, v.join(" "));
console.log("total", FINDINGS.length);
