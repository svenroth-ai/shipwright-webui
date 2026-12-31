#!/usr/bin/env node
/*
 * turn-runner-main.mjs — the runner program of the turn port, started by `sw loop` (plain JavaScript so that `node`
 * runs the same file from src and dist). One JSON object per line on standard input and output (turn-wire.ts); the
 * step itself runs in the WebUI server, which this program reaches with the loop's secret from the environment:
 * SHIPWRIGHT_TURN_URL, SHIPWRIGHT_TURN_CHANGE, SHIPWRIGHT_TURN_SECRET. Nothing is taken from the command line.
 *
 * The last line is always the outcome; exit code 0 exactly when it says ok.
 */
import http from "node:http";
import { createInterface } from "node:readline";

const { SHIPWRIGHT_TURN_URL: url, SHIPWRIGHT_TURN_CHANGE: change, SHIPWRIGHT_TURN_SECRET: secret } = process.env;

const inputs = new Set();
const taken = new Set();
let session = null;
let turnId = null;
let asked = false;
let over = false;
/** Lines that came before the server named the step. */
const early = [];

function write(line, then) {
  process.stdout.write(`${JSON.stringify(line)}\n`, then);
}

function finish(outcome) {
  if (over) return;
  over = true;
  const notTaken = [...inputs].filter((id) => !taken.has(id));
  write({ ...outcome, not_taken: notTaken }, () => process.exit(outcome.ok ? 0 : 1));
}

const failed = (failure) => finish({ type: "outcome", ok: false, subtype: null, failure, session, usage: null, declined: [] });

function post(path, body, onResponse) {
  const data = JSON.stringify(body);
  const req = http.request(new URL(`/api/internal/sw-turns/${encodeURIComponent(change)}${path}`, url), {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data), "x-sw-turn-secret": secret },
  }, onResponse);
  req.on("error", (err) => { if (path === "") failed(`the WebUI server is not reachable: ${err.code ?? err.message}`); });
  req.end(data);
}

function answer(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return failed("damaged line from the server");
  }
  if (event.type === "outcome") return finish(event);
  if (event.type === "started") session = event.session;
  if (event.type === "taken") taken.add(event.id);
  write(event);
}

function start(request) {
  post("", request, (res) => {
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
}

function forward(message) {
  if (!turnId) return void early.push(message);
  const done = (res) => res.resume();
  if (message.type === "stop") post(`/${turnId}/stop`, {}, done);
  else post(`/${turnId}/input`, { id: message.id, payload: message.payload }, done);
}

/** Inputs go one after the other, so they reach the client in the order given. */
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
    return start(message);
  }
  if (message?.type === "input" && typeof message.id === "string") {
    inputs.add(message.id);
    forward(message);
  } else if (message?.type === "stop") forward(message);
  else failed("unknown line on standard input");
}

if (!url || !change || !secret) failed("SHIPWRIGHT_TURN_URL, SHIPWRIGHT_TURN_CHANGE and SHIPWRIGHT_TURN_SECRET must be set");
else {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on("line", read);
  lines.on("close", () => { if (!asked) failed("no request on standard input"); });
}
