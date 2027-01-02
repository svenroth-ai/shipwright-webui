#!/usr/bin/env node
/*
 * turn-runner-main.mjs — the runner program of the turn port, started by `sw loop` (plain JavaScript so that `node`
 * runs the same file from src and dist). One JSON object per line on standard input and output (turn-wire.ts); the
 * step itself runs in the WebUI server, which this program reaches with the loop's secret from the environment:
 * SHIPWRIGHT_TURN_URL, SHIPWRIGHT_TURN_CHANGE, SHIPWRIGHT_TURN_SECRET. Nothing is taken from the command line.
 *
 * The last line is always the outcome. Exit code 0: ok. 1: not ok, and the step has ended or never started. 3: not ok and
 * the end of the step is not confirmed (the outcome says may_still_run): no second author in that working copy. The end of standard input is a stop: the
 * loop holds it open until the outcome, so a loop that died ends its step.
 */
import http from "node:http";
import { createInterface } from "node:readline";

const { SHIPWRIGHT_TURN_URL: url, SHIPWRIGHT_TURN_CHANGE: change, SHIPWRIGHT_TURN_SECRET: secret } = process.env;

const inputs = new Set();
const taken = new Set();
let session = null;
/** Every model so far, once a second one ran: the core has to learn them however the step ends. */
let models = null;
/** Those already given to the loop in a line of their own. */
const named = new Set();

/** A further model ran: kept for an outcome of this program, and given to a core that takes it at once. */
function ran(event) {
  // The core reads an empty name or another type as a damaged line, in a model line and in the outcome.
  models = event.models.filter((model) => typeof model === "string" && model.trim() !== "");
  if (!event.line || session === null) return; // no such line before `started`, or for a core that takes none
  for (const model of models.slice(1)) {
    if (named.has(model)) continue;
    named.add(model);
    write({ type: "model", model });
  }
}
/** The ids the request lists; `taken` and `not_taken` name no other. */
let listed = null;
const known = (id) => listed === null || listed.has(id);
let turnId = null;
let asked = false;
let over = false;
/** Lines that came before the server named the step. */
const early = [];
process.stdout.on("error", () => { if (over) process.exit(MAY_STILL_RUN); });

function write(line, then) {
  // A loop that is gone reads nothing.
  process.stdout.write(`${JSON.stringify(line)}\n`, then);
}

/** How long standard input is still read once the outcome is known, so that an input already sent is listed. */
const DRAIN_MS = 100;
/** How long a stop may take to bring the outcome before the connection is given up (the server then stops too). */
const STOP_MS = 30_000;

function finish(outcome) {
  if (over) return;
  over = true;
  setTimeout(() => {
    const notTaken = [...inputs].filter((id) => !taken.has(id) && known(id));
    const code = outcome.may_still_run ? MAY_STILL_RUN : outcome.ok ? 0 : 1;
    // An outcome nobody received confirms nothing.
    write({ ...outcome, not_taken: notTaken }, (err) => process.exit(err ? MAY_STILL_RUN : code));
  }, DRAIN_MS);
}

/** The exit code for a step whose end is not confirmed. */
const MAY_STILL_RUN = 3;
/** True from the moment the request may have reached the server until the server refuses it. */
let sent = false;

/** A failure of this program; once the request is on its way it cannot say that the step has ended. */
const failed = (failure) =>
  finish({ type: "outcome", ok: false, subtype: null, failure, session, usage: null, declined: [], ...(sent ? { may_still_run: true } : {}), ...(models ? { models } : {}) });

const NEVER_CONNECTED = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EADDRNOTAVAIL", "EHOSTUNREACH", "ENETUNREACH"]);

function post(path, body, onResponse) {
  const data = JSON.stringify(body);
  const req = http.request(new URL(`/api/internal/sw-turns/${encodeURIComponent(change)}${path}`, url), {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data), "x-sw-turn-secret": secret },
  }, onResponse);
  req.on("error", (err) => {
    if (path !== "") return;
    if (NEVER_CONNECTED.has(err.code)) sent = false;
    failed(`the WebUI server is not reachable: ${err.code ?? err.message}`);
  });
  req.end(data);
  return req;
}

function answer(line) {
  if (over) return; // no line follows the outcome
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return failed("damaged line from the server");
  }
  if (event.type === "outcome") return finish(event);
  if (event.type === "model") return ran(event);
  if (event.type === "started") session = event.session;
  if (event.type === "taken") {
    if (taken.has(event.id)) return;
    taken.add(event.id);
    if (!known(event.id)) return;
  }
  write(event);
}

function start(request) {
  post("", request, (res) => {
    if (res.statusCode !== 200) sent = false; // refused: nothing was started
    res.setEncoding("utf8");
    let pending = "";
    res.on("data", (chunk) => {
      pending += chunk;
      if (res.statusCode !== 200) return;
      let i;
      while ((i = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, i);
        pending = pending.slice(i + 1);
        if (line) answer(line);
      }
    });
    res.on("error", () => failed("the connection to the WebUI server broke"));
    res.on("close", () => {
      if (res.statusCode === 200) return failed("the server ended without an outcome");
      let why = pending;
      try { why = JSON.parse(pending).error; } catch { /* the text itself */ }
      failed(`refused (${res.statusCode}): ${String(why).slice(0, 300)}`);
    });
    turnId = res.headers["x-sw-turn-id"] ?? null;
    if (turnId) for (const line of early.splice(0)) forward(line);
  });
  sent = true;
}

/** One call at a time, so inputs reach the client in the order given. */
let calls = Promise.resolve();

function forward(message) {
  if (!turnId) return void early.push(message);
  const path = message.type === "stop" ? `/${turnId}/stop` : `/${turnId}/input`;
  const body = message.type === "stop" ? {} : { id: message.id, payload: message.payload };
  calls = calls.then(() => new Promise((next) => post(path, body, (res) => res.resume()).on("close", next)));
}

function read(line) {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return failed("damaged line on standard input");
  }
  if (!asked) {
    if (message?.type !== "request") return failed("the first line must be the request");
    asked = true;
    if (Array.isArray(message.message_ids)) listed = new Set(message.message_ids);
    try {
      return start(message);
    } catch (err) {
      return failed(`SHIPWRIGHT_TURN_URL is not usable: ${err.message}`);
    }
  }
  if (message?.type === "input" && typeof message.id === "string") {
    inputs.add(message.id);
    if (!over) forward(message);
  } else if (message?.type === "stop") {
    if (!over) forward(message);
  } else failed("unknown line on standard input");
}

/** The loop no longer writes: it is gone or gives the step up. */
function ended() {
  if (!asked) return failed("no request on standard input");
  if (over) return;
  forward({ type: "stop" });
  setTimeout(() => failed("standard input ended and the server did not confirm the stop"), STOP_MS).unref();
}

if (!url || !change || !secret) failed("SHIPWRIGHT_TURN_URL, SHIPWRIGHT_TURN_CHANGE and SHIPWRIGHT_TURN_SECRET must be set");
else {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on("line", read);
  lines.on("close", ended);
}
