/**
 * Operation-level delivery evidence for one automatic recall
 * (change diagnose-memory-recall-delivery, tasks 2.1-2.2).
 *
 * One automatic recall may fan out to two backend queries whose sub-results
 * are merged and filtered down to the delivered ordinary memories. The
 * per-query audit entries keep their legacy semantics (`resultCount` is the
 * final delivered count repeated per sub-query), so this module builds the
 * single optional summary attached to exactly one of them: execution counts,
 * raw hits of successful queries, merged / coverage-excluded / ranked /
 * safety-blocked / final counts, one wall-clock total (never summed across
 * parallel queries), per-scope projection outcomes, and stage durations.
 *
 * Body-free by construction: only the operation id (carried by the audit
 * entry itself), closed enums, bounded counts, and durations. No query text,
 * no memory body, no source/owner identifier, no path. Stages that never
 * executed (no backend ran) stay absent — consumers must read absence as
 * unknown, never as zero. The builder never throws: hostile counts are
 * sanitized to "unknown" so a recording failure can never change delivery.
 */

import type { SearchExecutionStatus } from "./search/selector.js";
export type RecallDeliveryOutcome =
  "succeeded" | "empty" | "partial-failure" | "no-backend" | "all-failed";

export type ProjectionScopeStatus = "injected" | "omitted" | "unavailable";

export interface ScopeProjectionOutcome {
  budgetChars: number;
  /** Delivered characters when injected. */
  chars?: number;
  /** Closed delivery reason code when omitted (e.g. "over-budget"). */
  reason?: string;
  /** Characters the projection needed when omitted with known content. */
  requiredChars?: number;
  scope: "global" | "project";
  status: ProjectionScopeStatus;
}

export interface RecallDeliverySummary {
  /** Merged minus covered-excluded (superseded/dedupe/budget drops land in the next delta). */
  afterCoveredCount?: number;
  /** After ranking + item/character budgets. */
  afterRankingCount?: number;
  /** Rows blocked by the safety filter at the final stage. */
  blockedCount?: number;
  /** Merged rows excluded because an injected projection already covers them. */
  coveredExcludedCount?: number;
  /** Whole-operation wall clock, counted once. */
  durationMs: number;
  failedQueryCount: number;
  /** Ordinary memories actually delivered (also the legacy per-entry resultCount). */
  finalCount: number;
  /** Parallel projection-delivery window; absent when delivery is not wired. */
  mentalMs?: number;
  /** After merge/dedup; absent when no query succeeded. */
  mergedCount?: number;
  outcome: RecallDeliveryOutcome;
  /**
   * Per-scope projection attribution. Absent when delivery is not wired;
   * when present it always carries both scopes (missing evidence reads as
   * "unavailable", never as absent-by-guess).
   */
  projections?: ScopeProjectionOutcome[];
  queryCount: number;
  /** Sequential ranking + safety-filter window. */
  rankMs?: number;
  /** Sum of raw hits over successful queries; absent when none succeeded. */
  rawHitCount?: number;
  /** Parallel search window (all queries). */
  searchMs?: number;
  succeededQueryCount: number;
  version: 1;
}

/** One issued query as seen by the builder: null when the search threw. */
export interface RecallQueryOutcomeInput {
  backendName: string | null;
  executionStatus: SearchExecutionStatus;
  resultCount: number;
}

export interface BuildRecallDeliverySummaryInput {
  afterRankingCount?: number;
  blockedCount?: number;
  /** Merged rows whose id an injected projection covers; only when delivery ran. */
  coveredExcludedCount?: number;
  durationMs: number;
  finalCount: number;
  mentalMs?: number;
  /** Post-merge row count; only meaningful when a query succeeded. */
  mergedCount?: number;
  outcomes: ReadonlyArray<RecallQueryOutcomeInput | null>;
  projectionBudgetChars: number;
  /** Delivery scope outcomes; null/undefined when delivery is not wired. */
  projections?: readonly ScopeProjectionOutcome[] | null;
  rankMs?: number;
  searchMs?: number;
}

const MAX_COUNT = 99_999;
const OUTCOMES: ReadonlySet<string> = new Set([
  "succeeded",
  "empty",
  "partial-failure",
  "no-backend",
  "all-failed",
]);
const PROJECTION_STATUSES: ReadonlySet<string> = new Set([
  "injected",
  "omitted",
  "unavailable",
]);
const REASON_PATTERN = /^[a-z][a-z-]*$/;

/** Finite, truncated, clamped count; undefined = unknown (never guessed). */
function count(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(MAX_COUNT, Math.max(0, Math.trunc(value)));
}

/** Optional-field count: hostile values stay unknown instead of clamping to zero. */
function optionalCount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    return undefined;
  return Math.min(MAX_COUNT, Math.trunc(value));
}

function isCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_COUNT
  );
}

function cleanReason(value: unknown): string | undefined {
  return typeof value === "string" && REASON_PATTERN.test(value) ? value : undefined;
}

function normalizeProjections(
  projections: readonly ScopeProjectionOutcome[] | null | undefined,
  budgetChars: number,
): ScopeProjectionOutcome[] | undefined {
  if (projections === null || projections === undefined) return undefined;
  const budget = count(budgetChars) ?? 0;
  const byScope = new Map<string, ScopeProjectionOutcome>();
  for (const entry of projections) {
    if (!entry || typeof entry !== "object") continue;
    const scope = entry.scope;
    if (scope !== "global" && scope !== "project") continue;
    if (!PROJECTION_STATUSES.has(entry.status)) continue;
    const status = entry.status;
    const reason = status === "omitted" ? cleanReason(entry.reason) : undefined;
    const chars = status === "injected" ? optionalCount(entry.chars) : undefined;
    const requiredChars =
      status === "omitted" ? optionalCount(entry.requiredChars) : undefined;
    const clean: ScopeProjectionOutcome = {
      scope,
      status,
      budgetChars: count(entry.budgetChars) ?? budget,
      ...(reason
        ? {
            reason,
          }
        : {}),
      ...(chars !== undefined
        ? {
            chars,
          }
        : {}),
      ...(requiredChars !== undefined
        ? {
            requiredChars,
          }
        : {}),
    };
    const existing = byScope.get(scope);
    // Duplicate evaluations for one scope: an injected outcome wins over a skip.
    if (!existing || (existing.status !== "injected" && status === "injected")) {
      byScope.set(scope, clean);
    }
  }
  return (
    [
      "global",
      "project",
    ] as const
  ).map(
    (scope) =>
      byScope.get(scope) ?? {
        scope,
        budgetChars: budget,
        status: "unavailable" as const,
      },
  );
}

export function buildRecallDeliverySummary(
  input: BuildRecallDeliverySummaryInput,
): RecallDeliverySummary {
  const outcomes = Array.isArray(input.outcomes) ? input.outcomes : [];
  let succeeded = 0;
  let rawHitTotal = 0;
  let sawFailure = false;
  let sawDegradation = false;
  for (const outcome of outcomes) {
    if (outcome === null || outcome === undefined) {
      sawFailure = true;
      continue;
    }
    sawFailure ||= outcome.executionStatus === "all-failed";
    sawDegradation ||= outcome.executionStatus === "partial-failure";
    if (outcome.backendName !== null) {
      succeeded += 1;
      rawHitTotal += count(outcome.resultCount) ?? 0;
    }
  }
  const queryCount = outcomes.length;
  const failed = Math.max(0, queryCount - succeeded);

  let outcome: RecallDeliveryOutcome;
  if (succeeded === 0) {
    outcome = sawFailure ? "all-failed" : "no-backend";
  } else if (failed > 0 || sawDegradation) {
    outcome = "partial-failure";
  } else if (rawHitTotal === 0) {
    outcome = "empty";
  } else {
    outcome = "succeeded";
  }

  const merged = succeeded > 0 ? count(input.mergedCount) : undefined;
  const covered = succeeded > 0 ? count(input.coveredExcludedCount) : undefined;
  const afterRanking = succeeded > 0 ? count(input.afterRankingCount) : undefined;
  const blocked = succeeded > 0 ? count(input.blockedCount) : undefined;
  const projections = normalizeProjections(
    input.projections,
    input.projectionBudgetChars,
  );
  const searchMs = count(input.searchMs);
  const mentalMs = count(input.mentalMs);
  const rankMs = count(input.rankMs);

  return {
    version: 1,
    outcome,
    queryCount,
    failedQueryCount: failed,
    succeededQueryCount: succeeded,
    ...(succeeded > 0
      ? {
          rawHitCount: Math.min(MAX_COUNT, rawHitTotal),
        }
      : {}),
    ...(merged !== undefined
      ? {
          mergedCount: merged,
        }
      : {}),
    ...(covered !== undefined && merged !== undefined
      ? {
          afterCoveredCount: Math.max(0, merged - covered),
          coveredExcludedCount: covered,
        }
      : {}),
    ...(afterRanking !== undefined
      ? {
          afterRankingCount: afterRanking,
        }
      : {}),
    ...(blocked !== undefined
      ? {
          blockedCount: blocked,
        }
      : {}),
    durationMs: count(input.durationMs) ?? 0,
    finalCount: count(input.finalCount) ?? 0,
    ...(searchMs !== undefined
      ? {
          searchMs,
        }
      : {}),
    ...(mentalMs !== undefined
      ? {
          mentalMs,
        }
      : {}),
    ...(rankMs !== undefined
      ? {
          rankMs,
        }
      : {}),
    ...(projections
      ? {
          projections,
        }
      : {}),
  };
}

function isScopeProjectionOutcome(value: unknown): value is ScopeProjectionOutcome {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  if (entry.scope !== "global" && entry.scope !== "project") return false;
  if (typeof entry.status !== "string" || !PROJECTION_STATUSES.has(entry.status))
    return false;
  if (!isCount(entry.budgetChars)) return false;
  if (entry.reason !== undefined && cleanReason(entry.reason) === undefined)
    return false;
  if (entry.chars !== undefined && !isCount(entry.chars)) return false;
  if (entry.requiredChars !== undefined && !isCount(entry.requiredChars)) return false;
  return true;
}

/**
 * Consumer-side shape check. A malformed summary is rejected wholesale so
 * callers fall back to legacy per-entry counting instead of treating missing
 * or corrupt stage fields as zero.
 */
export function isRecallDeliverySummary(
  value: unknown,
): value is RecallDeliverySummary {
  if (typeof value !== "object" || value === null) return false;
  const summary = value as Record<string, unknown>;
  if (summary.version !== 1) return false;
  if (typeof summary.outcome !== "string" || !OUTCOMES.has(summary.outcome))
    return false;
  for (const key of [
    "queryCount",
    "succeededQueryCount",
    "failedQueryCount",
    "finalCount",
    "durationMs",
  ] as const) {
    if (!isCount(summary[key])) return false;
  }
  for (const key of [
    "rawHitCount",
    "mergedCount",
    "coveredExcludedCount",
    "afterCoveredCount",
    "afterRankingCount",
    "blockedCount",
    "searchMs",
    "mentalMs",
    "rankMs",
  ] as const) {
    if (summary[key] !== undefined && !isCount(summary[key])) return false;
  }
  if (summary.projections !== undefined) {
    if (!Array.isArray(summary.projections)) return false;
    if (!summary.projections.every(isScopeProjectionOutcome)) return false;
  }
  return true;
}

/** Minimal entry shape shared by the audit consumers. */
export interface RecallSummaryAuditEntry {
  action: string;
  metadata: {
    operationId?: unknown;
    recallDeliverySummary?: unknown;
  };
}

/**
 * Index the (single) summary-bearing recall entry per operation. Legacy
 * entries without a summary — and entries without an operation id — are not
 * mergeable samples and stay out of the map; their original values remain
 * available to legacy per-entry counting.
 */
export function deliverySummariesByOperation(
  entries: readonly RecallSummaryAuditEntry[],
): Map<string, RecallDeliverySummary> {
  const byOperation = new Map<string, RecallDeliverySummary>();
  for (const entry of entries) {
    if (entry.action !== "recall") continue;
    const operationId = entry.metadata?.operationId;
    if (typeof operationId !== "string" || operationId.length === 0) continue;
    if (byOperation.has(operationId)) continue;
    const summary = entry.metadata?.recallDeliverySummary;
    if (isRecallDeliverySummary(summary)) byOperation.set(operationId, summary);
  }
  return byOperation;
}
