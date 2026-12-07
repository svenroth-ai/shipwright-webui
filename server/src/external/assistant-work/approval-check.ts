/*
 * approval-check.ts — is this exact start allowed by Leadwright's state?
 * (FR-01.82). The body is never believed: the stored request must hold the same
 * command, and either the assistant acts on its own or the operator approved
 * this very text.
 */
import type { LeadwrightItem } from "../../core/leadwright-state-items.js";
import type { WorkSnapshot } from "../../core/leadwright-work-state.js";
import type { WorkBody } from "./body.js";
import type { WorkErrorCode } from "./errors.js";

export type ApprovalVerdict =
  /** `inInbox`: the operator himself pressed approve on this item. */
  { ok: true; inInbox: boolean } | { ok: false; error: WorkErrorCode; detail: string };

const refuse = (error: WorkErrorCode, detail: string): ApprovalVerdict => ({ ok: false, error, detail });
const OPEN_STATES = new Set(["pending", "executing"]);
const APPROVED_REQUEST_STATES = new Set(["proposed", "converted", "pending", "executing"]);

type DecidedItem = LeadwrightItem & { answerSha256?: string; decidedBy?: string };

export function checkApproval(body: WorkBody, snapshot: WorkSnapshot): ApprovalVerdict {
  const request = snapshot.request;
  if (request === undefined || request.assistant !== body.assistant || request.kind !== "task_create" || request.work === undefined) {
    return refuse("request_not_found", "no work request of this assistant under this id");
  }
  const work = request.work;
  if (
    request.text !== body.prompt || work.sha256 !== body.sha256 || work.kind !== body.kind || work.project !== body.project ||
    work.campaign !== body.campaign || work.triageId !== body.triageId || request.title !== body.title
  ) {
    return refuse("digest_mismatch", "the body differs from the stored request");
  }
  const assistant = Object.hasOwn(snapshot.assistants, body.assistant) ? snapshot.assistants[body.assistant] : undefined;
  if (assistant === undefined || assistant.status !== "active") return refuse("assistant_inactive", "the assistant is not active");
  const stage = (assistant as { stage?: string }).stage;
  if (stage !== "proposes" && stage !== "acts") return refuse("not_approved", "this assistant only watches");

  if (body.itemId === null) {
    if (stage !== "acts") return refuse("not_approved", "only an acting assistant starts without an approval");
    if (!OPEN_STATES.has(request.state)) return refuse("not_approved", `the request is ${request.state}`);
    if (work.operatorOnly !== undefined) return refuse("not_approved", "the request waits for the operator");
    if (request.item !== undefined) return refuse("not_approved", "the request has an approval item");
    return { ok: true, inInbox: false };
  }

  const item = Object.hasOwn(snapshot.items, body.itemId) ? (snapshot.items[body.itemId] as DecidedItem) : undefined;
  if (item === undefined || item.kind !== "task_proposal" || item.assistant !== body.assistant) return refuse("not_approved", "no task proposal of this assistant under this id");
  if (item.ref !== body.requestId || request.item !== body.itemId) return refuse("not_approved", "the item and the request do not name each other");
  if (item.state !== "approved" && item.state !== "executing") return refuse("not_approved", `the item is ${item.state}`);
  if (item.answerSha256 !== body.sha256) return refuse("not_approved", "the approval is for another text");
  if (!APPROVED_REQUEST_STATES.has(request.state)) return refuse("not_approved", `the request is ${request.state}`);
  const decidedBy = item.decidedBy ?? "";
  const inInbox = decidedBy === "you";
  if (!inInbox && !decidedBy.startsWith("operator-turn:")) return refuse("not_approved", "the operator did not decide this item");
  if (work.operatorOnly !== undefined && !inInbox) return refuse("not_approved", "this request needs approval in the Inbox");
  return { ok: true, inInbox };
}
