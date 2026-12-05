/*
 * core/json-schema-subset.ts — validates a parsed JSON value against a
 * vendored JSON Schema (draft 2020-12), for the keyword subset Leadwright's
 * generated schemas use (assistant-sessions WU B1).
 *
 * Why not a library: this repo carries no JSON Schema validator, and the one
 * schema this exists for (`vendor/leadwright/leadwright-state.schema.json`)
 * is generated from zod by Leadwright and uses a small, closed keyword set.
 * Validating against the VENDORED FILE ITSELF (rather than a hand-written
 * TypeScript mirror of it) means a re-vendor is the only step needed when
 * Leadwright changes the shape.
 *
 * Fail-closed on vocabulary: `findUnsupportedKeywords` lists every keyword
 * a schema uses that this validator does not implement. The reader refuses
 * to start validating against such a schema (an ignored keyword would
 * silently accept data the producer rejects), and a test pins that the
 * vendored schema has none.
 *
 * Annotation-only keywords (`$schema`, `$id`, `$comment`, `title`,
 * `description`, `default`) are accepted and ignored; `default` is NOT
 * applied — readers apply their own defaults where the schema names one.
 */

type Schema = Record<string, unknown>;

export type SchemaValidationResult = { ok: true } | { ok: false; path: string; message: string };

const ANNOTATION_KEYWORDS = new Set(["$schema", "$id", "$comment", "title", "description", "default"]);
const ASSERTION_KEYWORDS = new Set([
  "$defs",
  "$ref",
  "type",
  "const",
  "enum",
  "oneOf",
  "properties",
  "patternProperties",
  "additionalProperties",
  "required",
  "items",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "maxItems",
  "minItems",
]);

/** Keywords the validator applies only when their value is a number. */
const NUMERIC_KEYWORDS = new Set(["minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "maxItems", "minItems"]);

/** Keys whose VALUE is a map of name -> subschema (the names are data, not keywords). */
const SCHEMA_MAP_KEYWORDS = new Set(["$defs", "properties", "patternProperties"]);

/**
 * Every keyword `schema` uses that this validator does not implement,
 * sorted and de-duplicated. Empty = the validator covers the schema fully.
 */
export function findUnsupportedKeywords(schema: unknown): string[] {
  const unsupported = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      if (!ANNOTATION_KEYWORDS.has(key) && !ASSERTION_KEYWORDS.has(key)) unsupported.add(key);
      if (ANNOTATION_KEYWORDS.has(key)) continue;
      // A supported keyword in a FORM the validator does not implement would
      // otherwise be skipped silently (plan review): report it as `key(form)`.
      const badForm =
        (key === "type" && typeof value !== "string") ||
        (key === "items" && (typeof value !== "object" || value === null || Array.isArray(value))) ||
        (key === "additionalProperties" &&
          typeof value !== "boolean" &&
          (typeof value !== "object" || value === null || Array.isArray(value))) ||
        (key === "$ref" && (typeof value !== "string" || !value.startsWith("#/$defs/"))) ||
        ((key === "oneOf" || key === "required" || key === "enum") && !Array.isArray(value)) ||
        (key === "required" && Array.isArray(value) && value.some((v) => typeof v !== "string")) ||
        (NUMERIC_KEYWORDS.has(key) && typeof value !== "number") ||
        (key === "pattern" && typeof value !== "string");
      if (badForm) unsupported.add(`${key}(form)`);
      if (SCHEMA_MAP_KEYWORDS.has(key) && typeof value === "object" && value !== null) {
        Object.values(value).forEach(walk);
      } else if (key === "oneOf" || key === "items" || key === "additionalProperties") {
        walk(value);
      }
    }
  };
  walk(schema);
  return [...unsupported].sort();
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

function typeMatches(expected: string, value: unknown): boolean {
  const actual = typeOf(value);
  if (expected === "number") return actual === "number" || actual === "integer";
  return actual === expected;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Schema)[k], (b as Schema)[k]));
}

/** JSON Pointer segment escaping (RFC 6901). */
function seg(key: string | number): string {
  return `/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`;
}

export class SchemaValidator {
  private readonly regexCache = new Map<string, RegExp>();

  constructor(private readonly root: Schema) {}

  validate(value: unknown): SchemaValidationResult {
    return this.check(this.root, value, "");
  }

  private regex(pattern: string): RegExp {
    let re = this.regexCache.get(pattern);
    if (!re) {
      re = new RegExp(pattern, "u");
      this.regexCache.set(pattern, re);
    }
    return re;
  }

  private resolveRef(ref: string): Schema {
    const prefix = "#/$defs/";
    if (!ref.startsWith(prefix)) throw new Error(`unsupported $ref ${ref}`);
    const defs = this.root.$defs as Record<string, Schema> | undefined;
    const target = defs?.[ref.slice(prefix.length)];
    if (!target) throw new Error(`unresolved $ref ${ref}`);
    return target;
  }

  private check(schema: Schema, value: unknown, path: string): SchemaValidationResult {
    const fail = (message: string, at = path): SchemaValidationResult => ({ ok: false, path: at || "/", message });

    if (typeof schema.$ref === "string") {
      const r = this.check(this.resolveRef(schema.$ref), value, path);
      if (!r.ok) return r;
    }
    if (typeof schema.type === "string" && !typeMatches(schema.type, value)) {
      return fail(`expected ${schema.type}, got ${typeOf(value)}`);
    }
    if ("const" in schema && !deepEqual(schema.const, value)) {
      return fail(`expected the constant ${JSON.stringify(schema.const)}`);
    }
    if (Array.isArray(schema.enum) && !schema.enum.some((e) => deepEqual(e, value))) {
      return fail(`expected one of ${schema.enum.map((e) => JSON.stringify(e)).join(", ")}`);
    }
    if (Array.isArray(schema.oneOf)) {
      const results = (schema.oneOf as Schema[]).map((s) => this.check(s, value, path));
      const passing = results.filter((r) => r.ok).length;
      if (passing !== 1) {
        if (passing === 0) {
          // Report the deepest failure: the branch that got furthest is the
          // one the author most likely meant.
          const deepest = results
            .filter((r): r is Extract<SchemaValidationResult, { ok: false }> => !r.ok)
            .sort((a, b) => b.path.length - a.path.length)[0];
          return deepest ?? fail("matches no alternative");
        }
        return fail(`matches ${passing} alternatives, expected exactly one`);
      }
    }

    if (typeof value === "string") {
      if (typeof schema.minLength === "number" && [...value].length < schema.minLength) {
        return fail(`shorter than ${schema.minLength}`);
      }
      if (typeof schema.maxLength === "number" && [...value].length > schema.maxLength) {
        return fail(`longer than ${schema.maxLength}`);
      }
      if (typeof schema.pattern === "string" && !this.regex(schema.pattern).test(value)) {
        return fail(`does not match ${schema.pattern}`);
      }
    }
    if (typeof value === "number") {
      if (typeof schema.minimum === "number" && value < schema.minimum) return fail(`below ${schema.minimum}`);
      if (typeof schema.maximum === "number" && value > schema.maximum) return fail(`above ${schema.maximum}`);
      if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) {
        return fail(`not above ${schema.exclusiveMinimum}`);
      }
    }
    if (Array.isArray(value) && typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      return fail(`more than ${schema.maxItems} items`);
    }
    if (Array.isArray(value) && typeof schema.minItems === "number" && value.length < schema.minItems) {
      return fail(`fewer than ${schema.minItems} items`);
    }
    if (Array.isArray(value) && typeof schema.items === "object" && schema.items !== null) {
      for (let i = 0; i < value.length; i++) {
        const r = this.check(schema.items as Schema, value[i], path + seg(i));
        if (!r.ok) return r;
      }
    }
    if (typeOf(value) === "object") return this.checkObject(schema, value as Schema, path);
    return { ok: true };
  }

  private checkObject(schema: Schema, value: Schema, path: string): SchemaValidationResult {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required as string[]) {
        if (!Object.hasOwn(value, key)) return { ok: false, path: path + seg(key), message: "is required" };
      }
    }
    const properties = (schema.properties ?? {}) as Record<string, Schema>;
    const patternProperties = (schema.patternProperties ?? {}) as Record<string, Schema>;
    const hasShapeKeywords = "properties" in schema || "patternProperties" in schema || "additionalProperties" in schema;
    if (!hasShapeKeywords) return { ok: true };

    for (const [key, child] of Object.entries(value)) {
      let matched = false;
      if (Object.hasOwn(properties, key)) {
        matched = true;
        const r = this.check(properties[key], child, path + seg(key));
        if (!r.ok) return r;
      }
      for (const [pattern, sub] of Object.entries(patternProperties)) {
        if (this.regex(pattern).test(key)) {
          matched = true;
          const r = this.check(sub, child, path + seg(key));
          if (!r.ok) return r;
        }
      }
      if (matched) continue;
      const additional = schema.additionalProperties;
      if (additional === false) return { ok: false, path: path + seg(key), message: "is not allowed here" };
      if (typeof additional === "object" && additional !== null) {
        const r = this.check(additional as Schema, child, path + seg(key));
        if (!r.ok) return r;
      }
    }
    return { ok: true };
  }
}
