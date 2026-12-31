/*
 * schema.ts — checks values against the part of the Codex app-server schema the chat uses (app-server-schema.json,
 * whose header names the Codex version), and builds values that fit it. Test-only.
 */
import { readFileSync } from "node:fs";

type S = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- JSON Schema nodes

export const SCHEMA = JSON.parse(readFileSync(new URL("./app-server-schema.json", import.meta.url), "utf8")) as S;
const deref = (s: S): S => (s.$ref ? deref(SCHEMA.definitions[s.$ref.split("/").pop()]) : s);
const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);

/** The first way `value` does not fit `node`, or null. */
export function problem(node: S | boolean, value: unknown, at = "$"): string | null {
  if (node === true) return null;
  if (node === false) return `${at}: not allowed`;
  const s = deref(node);
  if (s.allOf) for (const part of s.allOf) { const p = problem(part, value, at); if (p) return p; }
  const either: S[] | undefined = s.anyOf ?? s.oneOf;
  if (either && either.every((o) => problem(o, value, at) !== null)) return `${at}: fits none of the forms (${either.map((o) => problem(o, value, at))[0]})`;
  if (s.enum && !s.enum.includes(value)) return `${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(s.enum)}`;
  if (s.type) {
    const types: string[] = [s.type].flat();
    const got = typeOf(value);
    if (!types.includes(got) && !(got === "integer" && types.includes("number"))) return `${at}: ${got}, expected ${types.join("|")}`;
  }
  if (typeOf(value) === "object") {
    const o = value as S;
    for (const k of s.required ?? []) if (!(k in o)) return `${at}.${k}: missing`;
    for (const [k, v] of Object.entries(o)) {
      const prop = s.properties?.[k] ?? (s.properties && !either && s.additionalProperties === undefined ? false : (s.additionalProperties ?? true));
      const p = problem(prop, v, `${at}.${k}`);
      if (p) return p;
    }
  }
  if (Array.isArray(value) && s.items) for (const [i, v] of value.entries()) { const p = problem(s.items, v, `${at}[${i}]`); if (p) return p; }
  return null;
}

/** The smallest value that fits `node`, with `over` on top. */
export function sample(node: S, over: S = {}): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  const s = deref(node);
  if (s.allOf) return sample(s.allOf[0], over);
  if (s.anyOf ?? s.oneOf) {
    const forms: S[] = s.anyOf ?? s.oneOf;
    const wanted = forms.find((f) => over.type !== undefined && deref(f).properties?.type?.enum?.includes(over.type));
    return sample(wanted ?? forms.find((f) => deref(f).type === "null") ?? forms[0]!, over);
  }
  if (s.enum) return s.enum[0];
  const type = [s.type].flat().includes("null") ? "null" : [s.type].flat()[0];
  if (type === "object" || s.properties) {
    const out: S = {};
    for (const k of s.required ?? []) out[k] = sample(s.properties[k]);
    return { ...out, ...over };
  }
  return { null: null, string: "x", integer: 1, number: 1, boolean: false, array: [] }[type as string] ?? null;
}
