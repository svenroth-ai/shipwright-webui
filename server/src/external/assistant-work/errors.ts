/*
 * errors.ts — the only error names the assistant work route answers (the
 * published contract) and their HTTP status. An error answer means that no
 * session was started; only `limit_reached` is worth sending again.
 */
export const WORK_ERRORS = {
  daemon_token_refused: 403,
  request_not_found: 404,
  digest_mismatch: 409,
  assistant_inactive: 409,
  not_approved: 409,
  project_not_allowed: 409,
  folder_untrusted: 409,
  campaign_unavailable: 409,
  triage_unavailable: 409,
  limit_reached: 429,
  idempotency_conflict: 409,
  start_failed: 500,
} as const;

export type WorkErrorCode = keyof typeof WORK_ERRORS;
