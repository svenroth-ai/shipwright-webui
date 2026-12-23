/**
 * Unit tests for deploy-logs.mjs — the earlier server logs a production start keeps
 * (FR-01.86, iterate-2026-12-23-chat-remote-reconnect-restart). Real temp files, the
 * rename is injected to play a file that another program holds.
 *
 * Run: node --test scripts/deploy-logs.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { keepServerLogs } from './deploy-logs.mjs';

// --- keepServerLogs: three earlier server logs survive a start (FR-01.86) ----

const logDirWith = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swap-logs-'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const paths = ['server-manual.log', 'server-manual.1.log', 'server-manual.2.log', 'server-manual.3.log'].map((n) => path.join(dir, n));
  const read = () => Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
  return { paths, read };
};

// @covers FR-01.86
test('keepServerLogs: keeps the logs of the last three runs, newest first', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.1.log': 'c', 'server-manual.2.log': 'b', 'server-manual.3.log': 'a' });
  assert.equal(keepServerLogs(paths), true);
  assert.deepEqual(read(), { 'server-manual.1.log': 'd', 'server-manual.2.log': 'c', 'server-manual.3.log': 'b' });
});

// @covers FR-01.86
test('keepServerLogs: a missing log is fine and the kept ones stay where they are', () => {
  const { paths, read } = logDirWith({ 'server-manual.1.log': 'c' });
  assert.equal(keepServerLogs(paths), true);
  assert.deepEqual(read(), { 'server-manual.1.log': 'c' });
});

// @covers FR-01.86
test('keepServerLogs: a log that cannot be moved says so and shifts nothing', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
  const busy = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
  const warnings = [];
  assert.equal(keepServerLogs(paths, busy, (m) => warnings.push(m)), false);
  assert.deepEqual(read(), { 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /could not be moved \(EBUSY\)/);
});

// @covers FR-01.86
test('keepServerLogs: a kept log that cannot be shifted does not stop the move of the current one', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.2.log': 'b' });
  const rename = (from, to) => {
    if (from.endsWith('.2.log')) throw Object.assign(new Error('busy'), { code: 'EPERM' });
    fs.renameSync(from, to);
  };
  assert.equal(keepServerLogs(paths, rename), true);
  assert.equal(read()['server-manual.1.log'], 'd');
});

const ALL_FOUR = { 'server-manual.log': 'd', 'server-manual.1.log': 'c', 'server-manual.2.log': 'b', 'server-manual.3.log': 'a' };
const heldRename = (isHeld) => (from, to) => {
  if (isHeld(from, to)) throw Object.assign(new Error('busy'), { code: 'EPERM' });
  fs.renameSync(from, to);
};

// @covers FR-01.86
test('keepServerLogs: a held second kept log loses no log, the current one is continued', () => {
  const { paths, read } = logDirWith(ALL_FOUR);
  const held = heldRename((from, to) => from.endsWith('.2.log') || to.endsWith('.2.log'));
  assert.equal(keepServerLogs(paths, held), false);
  assert.deepEqual(read(), ALL_FOUR);
});

// @covers FR-01.86
test('keepServerLogs: a held oldest kept log loses no newer log, the current one is continued', () => {
  const { paths, read } = logDirWith(ALL_FOUR);
  assert.equal(keepServerLogs(paths, heldRename((from, to) => from.endsWith('.3.log') || to.endsWith('.3.log'))), false);
  assert.deepEqual(read(), ALL_FOUR);
});

// @covers FR-01.86
test('keepServerLogs: a rotation that cannot finish is undone, the oldest log is not lost for nothing', () => {
  const { paths, read } = logDirWith(ALL_FOUR);
  const held = heldRename((from, to) => from.endsWith('.1.log') && to.endsWith('.2.log'));
  const warnings = [];
  assert.equal(keepServerLogs(paths, held, (m) => warnings.push(m)), false);
  assert.deepEqual(read(), ALL_FOUR);
  assert.equal(warnings.length, 1);
});

// @covers FR-01.86
test('keepServerLogs: with every slot filled the oldest log goes and nothing is left aside', () => {
  const { paths, read } = logDirWith({ ...ALL_FOUR, 'server-manual.3.log.old': 'z' });
  assert.equal(keepServerLogs(paths), true);
  assert.deepEqual(read(), { 'server-manual.1.log': 'd', 'server-manual.2.log': 'c', 'server-manual.3.log': 'b' });
});

// @covers FR-01.86
test('keepServerLogs: a held first kept log with free slots behind it loses no log', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
  const held = heldRename((from, to) => from.endsWith('.1.log') || to.endsWith('.1.log'));
  assert.equal(keepServerLogs(paths, held), false);
  assert.deepEqual(read(), { 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
});

// @covers FR-01.86
test('keepServerLogs: a free slot ends the shift, older logs stay', () => {
  const { paths, read } = logDirWith({ 'server-manual.log.moving': 'd', 'server-manual.2.log': 'c', 'server-manual.3.log': 'b' });
  assert.equal(keepServerLogs(paths), true);
  assert.deepEqual(read(), { 'server-manual.1.log': 'd', 'server-manual.2.log': 'c', 'server-manual.3.log': 'b' });
});

const heldAt = (ends) => (from, to) => {
  if (ends.some(([f, t]) => from.endsWith(f) && to.endsWith(t))) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
  fs.renameSync(from, to);
};

// @covers FR-01.86
test('keepServerLogs: when .1 is held the current log goes back and is continued', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
  const rename = heldAt([['.1.log', '.2.log'], ['.moving', '.1.log']]);
  assert.equal(keepServerLogs(paths, rename), false);
  assert.deepEqual(read(), { 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
});

// @covers FR-01.86
test('keepServerLogs: when the move back fails too the log is kept aside and the start still appends', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.1.log': 'c' });
  const warnings = [];
  const rename = heldAt([['.1.log', '.2.log'], ['.moving', '.1.log'], ['.moving', 'manual.log']]);
  assert.equal(keepServerLogs(paths, rename, (m) => warnings.push(m)), false);
  assert.deepEqual(read(), { 'server-manual.log.moving': 'd', 'server-manual.1.log': 'c' });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /server-manual\.log\.moving/);
});

// @covers FR-01.86
test('keepServerLogs: a log left aside by an earlier start becomes a generation of its own', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.log.moving': 'c', 'server-manual.1.log': 'b' });
  assert.equal(keepServerLogs(paths), true);
  assert.deepEqual(read(), { 'server-manual.1.log': 'd', 'server-manual.2.log': 'c', 'server-manual.3.log': 'b' });
});

// @covers FR-01.86
test('keepServerLogs: a log left aside with no current one is taken back first', () => {
  const { paths, read } = logDirWith({ 'server-manual.log.moving': 'c', 'server-manual.1.log': 'b' });
  assert.equal(keepServerLogs(paths), true);
  assert.deepEqual(read(), { 'server-manual.1.log': 'c', 'server-manual.2.log': 'b' });
});

// @covers FR-01.86
test('keepServerLogs: a log left aside that cannot be taken in is never overwritten', () => {
  const { paths, read } = logDirWith({ 'server-manual.log': 'd', 'server-manual.log.moving': 'c' });
  assert.equal(keepServerLogs(paths, heldAt([['.moving', '.1.log']])), false);
  assert.deepEqual(read(), { 'server-manual.log': 'd', 'server-manual.log.moving': 'c' });
});

// @covers FR-01.86
test('keepServerLogs: an undo that cannot go on stops, it never renames onto a log it did not move back', () => {
  const { paths, read } = logDirWith(ALL_FOUR);
  const held = heldRename((from, to) => (from.endsWith('.moving') && to.endsWith('.1.log')) || (from.endsWith('.2.log') && to.endsWith('.1.log')));
  assert.equal(keepServerLogs(paths, held), false);
  const after = read();
  assert.deepEqual(Object.values(after).sort(), ['a', 'b', 'c', 'd']); // every log is still there
  assert.equal(after['server-manual.log'], 'd');
});
