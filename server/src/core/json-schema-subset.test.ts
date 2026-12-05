/*
 * json-schema-subset.test.ts — the keyword subset the leadwright.json
 * reader validates with (assistant-sessions WU B1).
 */
import { describe, expect, it } from "vitest";

import { SchemaValidator, findUnsupportedKeywords } from "./json-schema-subset.js";

const v = (schema: Record<string, unknown>, value: unknown) => new SchemaValidator(schema).validate(value);

describe("SchemaValidator", () => {
  // @covers FR-01.71
  it("type: integer is not number-with-fraction, number accepts integers", () => {
    expect(v({ type: "integer" }, 1.5).ok).toBe(false);
    expect(v({ type: "number" }, 2).ok).toBe(true);
    expect(v({ type: "object" }, []).ok).toBe(false);
    expect(v({ type: "null" }, null).ok).toBe(true);
  });

  // @covers FR-01.71
  it("const and enum compare by value", () => {
    expect(v({ const: 1 }, 1).ok).toBe(true);
    expect(v({ const: "you" }, "me").ok).toBe(false);
    expect(v({ enum: ["a", "b"] }, "c")).toEqual({ ok: false, path: "/", message: 'expected one of "a", "b"' });
  });

  // @covers FR-01.71
  it("oneOf needs exactly one passing branch", () => {
    const schema = { oneOf: [{ type: "string" }, { type: "string", minLength: 1 }] };
    expect(v(schema, "x")).toMatchObject({ ok: false, message: "matches 2 alternatives, expected exactly one" });
    expect(v(schema, "").ok).toBe(true);
    expect(v(schema, 3).ok).toBe(false);
  });

  // @covers FR-01.71
  it("pattern honours lookahead (the `you` reservation) and unicode escapes", () => {
    const id = { type: "string", pattern: "^(?!you$)[a-z0-9][a-z0-9-]*$" };
    expect(v(id, "you").ok).toBe(false);
    expect(v(id, "your-helper").ok).toBe(true);
    const clean = { type: "string", pattern: "^[^\\u0000-\\u0008\\u2028\\u2029]*$" };
    expect(v(clean, "fine").ok).toBe(true);
    expect(v(clean, "bad line").ok).toBe(false);
  });

  // @covers FR-01.71
  it("string length counts code points, numbers respect min/max/exclusiveMinimum", () => {
    expect(v({ type: "string", maxLength: 1 }, "\u{1F600}").ok).toBe(true);
    expect(v({ type: "string", minLength: 1 }, "").ok).toBe(false);
    expect(v({ type: "number", exclusiveMinimum: 0 }, 0).ok).toBe(false);
    expect(v({ type: "number", minimum: 0, maximum: 1 }, 1.5).ok).toBe(false);
  });

  // @covers FR-01.71
  it("objects: required, properties, patternProperties, additionalProperties false or a schema", () => {
    const schema = {
      type: "object",
      properties: { a: { type: "string" } },
      patternProperties: { "^x-": { type: "integer" } },
      required: ["a"],
      additionalProperties: false,
    };
    expect(v(schema, { a: "1", "x-n": 2 }).ok).toBe(true);
    expect(v(schema, {})).toEqual({ ok: false, path: "/a", message: "is required" });
    expect(v(schema, { a: "1", "x-n": "2" })).toMatchObject({ ok: false, path: "/x-n" });
    expect(v(schema, { a: "1", other: 1 })).toEqual({ ok: false, path: "/other", message: "is not allowed here" });
    expect(v({ type: "object", additionalProperties: { type: "string" } }, { k: 1 })).toMatchObject({ ok: false, path: "/k" });
  });

  // @covers FR-01.71
  it("$ref resolves into $defs and reports the nested path", () => {
    const schema = {
      type: "object",
      properties: { list: { type: "array", items: { $ref: "#/$defs/Item" } } },
      $defs: { Item: { type: "object", properties: { n: { type: "integer", minimum: 1 } }, required: ["n"] } },
    };
    expect(v(schema, { list: [{ n: 1 }, { n: 0 }] })).toEqual({ ok: false, path: "/list/1/n", message: "below 1" });
  });
});

describe("maxItems (assistant-sessions WU 9A: watchedProjects caps at 20)", () => {
  // @covers FR-01.71
  it("accepts an array at the limit and refuses one item more, naming the path", () => {
    const schema = { type: "object", properties: { list: { type: "array", items: { type: "string" }, maxItems: 2 } } };
    expect(v(schema, { list: ["a", "b"] }).ok).toBe(true);
    expect(v(schema, { list: ["a", "b", "c"] })).toEqual({ ok: false, path: "/list", message: "more than 2 items" });
    expect(findUnsupportedKeywords(schema)).toEqual([]);
    expect(findUnsupportedKeywords({ maxItems: "2" })).toEqual(["maxItems(form)"]);
  });
});

describe("minItems (wake-session WU 4: Leadwright 4a927cc's writeRootExceptions extensions need at least one)", () => {
  // @covers FR-01.78
  it("refuses an array one item short, naming the path, and a non-number minItems is unsupported", () => {
    const schema = { type: "object", properties: { list: { type: "array", items: { type: "string" }, minItems: 1 } } };
    expect(v(schema, { list: ["a"] }).ok).toBe(true);
    expect(v(schema, { list: [] })).toEqual({ ok: false, path: "/list", message: "fewer than 1 items" });
    expect(findUnsupportedKeywords(schema)).toEqual([]);
    expect(findUnsupportedKeywords({ minItems: "1" })).toEqual(["minItems(form)"]);
  });
});

describe("findUnsupportedKeywords", () => {
  // @covers FR-01.71
  it("lists an assertion keyword the validator would otherwise silently ignore", () => {
    expect(findUnsupportedKeywords({ type: "array", uniqueItems: 1, properties: { uniqueItems: { type: "string" } } })).toEqual([
      "uniqueItems",
    ]);
  });

  // @covers FR-01.71
  it("treats property names as data, not keywords", () => {
    expect(findUnsupportedKeywords({ properties: { format: { type: "string" } } })).toEqual([]);
  });

  // @covers FR-01.71
  it("lists a supported keyword written in a form the validator does not implement", () => {
    expect(findUnsupportedKeywords({ type: ["string", "null"] })).toEqual(["type(form)"]);
    expect(findUnsupportedKeywords({ type: "array", items: [{ type: "string" }] })).toEqual(["items(form)"]);
    expect(findUnsupportedKeywords({ additionalProperties: 1 })).toEqual(["additionalProperties(form)"]);
    expect(findUnsupportedKeywords({ $ref: "https://example.com/x.json" })).toEqual(["$ref(form)"]);
    expect(findUnsupportedKeywords({ oneOf: { type: "string" } })).toEqual(["oneOf(form)"]);
    // draft-4 boolean exclusiveMinimum, a string bound, a non-string pattern or required entry
    expect(findUnsupportedKeywords({ minimum: 0, exclusiveMinimum: true })).toEqual(["exclusiveMinimum(form)"]);
    expect(findUnsupportedKeywords({ minLength: "1" })).toEqual(["minLength(form)"]);
    expect(findUnsupportedKeywords({ pattern: 1 })).toEqual(["pattern(form)"]);
    expect(findUnsupportedKeywords({ required: ["a", 2] })).toEqual(["required(form)"]);
  });
});
