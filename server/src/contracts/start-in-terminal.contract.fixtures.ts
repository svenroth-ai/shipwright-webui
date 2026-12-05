/*
 * start-in-terminal.contract.fixtures.ts - the shared setup of start-in-terminal.contract.test and its split-off parts (pure move, nothing edited).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { it } from "vitest";

export const SRC = path.join(import.meta.dirname, "..");
export const contract = JSON.parse(readFileSync(path.join(import.meta.dirname, "start-in-terminal.contract.json"), "utf8")) as Contract;

export interface FieldSpec {
  type: string;
  const?: unknown;
  enum?: string[];
  onlyWhen?: string;
}
export interface ErrorSpec {
  error: string;
  status: number;
  on: string[];
  source: string;
}
export interface Contract {
  contractVersion: number;
  route: { path: string; methods: string[] };
  auth: { daemon: { header: string } };
  operations: { POST: { success: { status: number; fields: Record<string, FieldSpec> } }; GET: { success: { status: number; fields: Record<string, FieldSpec> } } };
  livenessStates: string[];
  interruptReasons: string[];
  operatorRouteRefusalReasons: string[];
  operatorRouteRefusalReasonsNotAnsweredHere: Record<string, string>;
  errors: ErrorSpec[];
}

/** Checks one JSON answer against a contract field table; returns the problems (empty = it matches). */
export function problemsOf(body: Record<string, unknown>, fields: Record<string, FieldSpec>, present: (name: string, spec: FieldSpec) => boolean): string[] {
  const problems: string[] = [];
  for (const [name, spec] of Object.entries(fields)) {
    const required = present(name, spec);
    if (!(name in body)) {
      if (required) problems.push(`missing field '${name}'`);
      continue;
    }
    const value = body[name];
    const types = spec.type.split("|");
    const actual = value === null ? "null" : typeof value;
    if (!types.includes(actual)) problems.push(`field '${name}' is ${actual}, the contract says ${spec.type}`);
    if ("const" in spec && value !== spec.const) problems.push(`field '${name}' is ${JSON.stringify(value)}, the contract says ${JSON.stringify(spec.const)}`);
    if (spec.enum !== undefined && value !== null && !spec.enum.includes(value as string)) problems.push(`field '${name}' value '${String(value)}' is not in the contract's list`);
  }
  for (const name of Object.keys(body)) if (!(name in fields)) problems.push(`field '${name}' is not in the contract`);
  return problems;
}
