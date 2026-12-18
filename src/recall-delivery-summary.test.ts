import { describe, expect, it } from "vitest";
import {
  buildRecallDeliverySummary,
  deliverySummariesByOperation,
  isRecallDeliverySummary,
  type RecallDeliverySummary,
} from "./recall-delivery-summary.ts";

const hit = (n: number) => ({
  backendName: "mnemosyne",
  executionStatus: "succeeded" as const,
  resultCount: n,
});
const noBackend = {
  backendName: null,
  executionStatus: "no-backend" as const,
  resultCount: 0,
};

describe("buildRecallDeliverySummary", () => {
  it("counts one operation whose parallel queries hit the same memory once", () => {
    const summary = buildRecallDeliverySummary({
      afterRankingCount: 1,
      blockedCount: 0,
      coveredExcludedCount: 0,
      durationMs: 120,
      finalCount: 1,
      mentalMs: 40,
      mergedCount: 1,
      projectionBudgetChars: 900,
      projections: [],
      rankMs: 5,
      searchMs: 100,
      outcomes: [
        hit(1),
        hit(1),
      ],
    });
    expect(summary).toMatchObject({
      afterCoveredCount: 1,
      afterRankingCount: 1,
      blockedCount: 0,
      coveredExcludedCount: 0,
      durationMs: 120,
      failedQueryCount: 0,
      finalCount: 1,
      mentalMs: 40,
      mergedCount: 1,
      outcome: "succeeded",
      queryCount: 2,
      rankMs: 5,
      rawHitCount: 2,
      searchMs: 100,
      succeededQueryCount: 2,
      version: 1,
    });
    // Neither scope had an evaluation: both reported unavailable, never absent-by-guess.
    expect(summary.projections).toEqual([
      {
        budgetChars: 900,
        scope: "global",
        status: "unavailable",
      },
      {
        budgetChars: 900,
        scope: "project",
        status: "unavailable",
      },
    ]);
  });

  it("distinguishes candidates removed after retrieval from a raw empty result", () => {
    const covered = buildRecallDeliverySummary({
      afterRankingCount: 0,
      blockedCount: 0,
      coveredExcludedCount: 2,
      durationMs: 10,
      finalCount: 0,
      mergedCount: 2,
      projectionBudgetChars: 900,
      projections: null,
      outcomes: [
        hit(2),
        hit(0),
      ],
    });
    expect(covered.outcome).toBe("succeeded");
    expect(covered.rawHitCount).toBe(2);
    expect(covered.afterCoveredCount).toBe(0);
    expect(covered.finalCount).toBe(0);
    expect(covered.projections).toBeUndefined();

    const blocked = buildRecallDeliverySummary({
      afterRankingCount: 1,
      blockedCount: 1,
      coveredExcludedCount: 0,
      durationMs: 10,
      finalCount: 0,
      mergedCount: 1,
      projectionBudgetChars: 900,
      projections: null,
      outcomes: [
        hit(1),
      ],
    });
    expect(blocked.afterRankingCount).toBe(1);
    expect(blocked.blockedCount).toBe(1);
    expect(blocked.finalCount).toBe(0);
  });

  it("marks a successful backend run with no candidates as empty", () => {
    const summary = buildRecallDeliverySummary({
      afterRankingCount: 0,
      blockedCount: 0,
      coveredExcludedCount: 0,
      durationMs: 10,
      finalCount: 0,
      mergedCount: 0,
      projectionBudgetChars: 900,
      projections: null,
      outcomes: [
        hit(0),
        hit(0),
      ],
    });
    expect(summary.outcome).toBe("empty");
    expect(summary.rawHitCount).toBe(0);
    expect(summary.mergedCount).toBe(0);
  });

  it("keeps retrieval stages unknown when no backend executed", () => {
    const summary = buildRecallDeliverySummary({
      durationMs: 3,
      finalCount: 0,
      projectionBudgetChars: 900,
      projections: null,
      searchMs: 3,
      outcomes: [
        noBackend,
        noBackend,
      ],
    });
    expect(summary).toMatchObject({
      failedQueryCount: 2,
      finalCount: 0,
      outcome: "no-backend",
      queryCount: 2,
      succeededQueryCount: 0,
    });
    // Unexecuted stages stay absent (unknown), never backfilled as zero.
    expect(summary.rawHitCount).toBeUndefined();
    expect(summary.mergedCount).toBeUndefined();
    expect(summary.afterCoveredCount).toBeUndefined();
    expect(summary.afterRankingCount).toBeUndefined();
    expect(summary.blockedCount).toBeUndefined();
  });

  it("separates partial failure (usable results kept) from all-failed", () => {
    const partial = buildRecallDeliverySummary({
      afterRankingCount: 1,
      blockedCount: 0,
      coveredExcludedCount: 0,
      durationMs: 10,
      finalCount: 1,
      mergedCount: 1,
      projectionBudgetChars: 900,
      projections: null,
      outcomes: [
        hit(1),
        null,
      ],
    });
    expect(partial).toMatchObject({
      failedQueryCount: 1,
      finalCount: 1,
      outcome: "partial-failure",
      rawHitCount: 1,
      succeededQueryCount: 1,
    });

    const allFailed = buildRecallDeliverySummary({
      durationMs: 10,
      finalCount: 0,
      projectionBudgetChars: 900,
      projections: null,
      outcomes: [
        null,
        null,
      ],
    });
    expect(allFailed.outcome).toBe("all-failed");
    expect(allFailed.rawHitCount).toBeUndefined();

    const mixedNoBackend = buildRecallDeliverySummary({
      durationMs: 10,
      finalCount: 0,
      projectionBudgetChars: 900,
      projections: null,
      outcomes: [
        null,
        noBackend,
      ],
    });
    expect(mixedNoBackend.outcome).toBe("all-failed");
  });

  it("attributes projection outcomes by scope without owner identifiers", () => {
    const summary = buildRecallDeliverySummary({
      afterRankingCount: 0,
      blockedCount: 0,
      coveredExcludedCount: 0,
      durationMs: 1,
      finalCount: 0,
      mergedCount: 0,
      projectionBudgetChars: 900,
      outcomes: [
        hit(0),
      ],
      projections: [
        {
          budgetChars: 900,
          chars: 450,
          scope: "global",
          status: "injected",
        },
        {
          budgetChars: 900,
          reason: "over-budget",
          requiredChars: 451,
          scope: "project",
          status: "omitted",
        },
      ],
    });
    expect(summary.projections).toEqual([
      {
        budgetChars: 900,
        chars: 450,
        scope: "global",
        status: "injected",
      },
      {
        budgetChars: 900,
        reason: "over-budget",
        requiredChars: 451,
        scope: "project",
        status: "omitted",
      },
    ]);
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("project-p-");
    expect(serialized).not.toContain("ownerKey");
  });

  it("sanitizes hostile counts instead of throwing or leaking non-numbers", () => {
    const summary = buildRecallDeliverySummary({
      afterRankingCount: -1 as never,
      blockedCount: undefined,
      coveredExcludedCount: "x" as never,
      durationMs: -10 as never,
      finalCount: Number.NaN as never,
      mergedCount: Number.POSITIVE_INFINITY as never,
      outcomes: [
        {
          backendName: "mnemosyne",
          resultCount: Number.NaN,
        },
        {
          backendName: "mnemosyne",
          resultCount: -5,
        },
        {
          backendName: "mnemosyne",
          resultCount: 1e9,
        },
      ] as never,
      projectionBudgetChars: 900,
      projections: [
        {
          budgetChars: 900,
          chars: -1,
          scope: "global",
          status: "injected",
        },
        {
          budgetChars: 900,
          reason: "bad reason with spaces",
          scope: "project",
          status: "omitted",
        },
      ] as never,
    });
    expect(Number.isFinite(summary.finalCount)).toBe(true);
    expect(summary.mergedCount).toBeUndefined();
    expect(summary.afterCoveredCount).toBeUndefined();
    expect(summary.durationMs).toBe(0);
    expect(summary.projections?.[0]).toMatchObject({
      scope: "global",
      status: "injected",
    });
    expect(summary.projections?.[0]?.chars).toBeUndefined();
    expect(summary.projections?.[1]?.reason).toBeUndefined();
    expect(isRecallDeliverySummary(summary)).toBe(true);
  });
});

describe("isRecallDeliverySummary / deliverySummariesByOperation", () => {
  const valid: RecallDeliverySummary = {
    durationMs: 5,
    failedQueryCount: 0,
    finalCount: 0,
    mergedCount: 0,
    outcome: "empty",
    queryCount: 2,
    rawHitCount: 0,
    succeededQueryCount: 2,
    version: 1,
  };

  it("accepts a well-formed summary and rejects malformed evidence", () => {
    expect(isRecallDeliverySummary(valid)).toBe(true);
    expect(isRecallDeliverySummary(null)).toBe(false);
    expect(
      isRecallDeliverySummary({
        ...valid,
        outcome: "great",
      }),
    ).toBe(false);
    expect(
      isRecallDeliverySummary({
        ...valid,
        finalCount: "0",
      }),
    ).toBe(false);
    expect(
      isRecallDeliverySummary({
        ...valid,
        rawHitCount: -1,
      }),
    ).toBe(false);
    expect(
      isRecallDeliverySummary({
        ...valid,
        projections: "global",
      }),
    ).toBe(false);
    expect(
      isRecallDeliverySummary({
        ...valid,
        projections: [
          {
            budgetChars: 900,
            scope: "sideways",
            status: "injected",
          },
        ],
      }),
    ).toBe(false);
  });

  it("indexes exactly one summary per operation and ignores legacy entries", () => {
    const entries = [
      {
        action: "recall",
        metadata: {
          operationId: "op-1",
          resultCount: 0,
        },
      },
      {
        action: "recall",
        metadata: {
          operationId: "op-1",
          recallDeliverySummary: valid,
          resultCount: 0,
        },
      },
      {
        action: "recall",
        metadata: {
          operationId: "op-2",
          resultCount: 3,
        },
      },
      {
        action: "mental-model",
        metadata: {
          operationId: "op-3",
          recallDeliverySummary: valid,
        },
      },
      {
        action: "recall",
        metadata: {
          recallDeliverySummary: valid,
          resultCount: 0,
        },
      },
    ];
    const byOperation = deliverySummariesByOperation(entries);
    expect([
      ...byOperation.keys(),
    ]).toEqual([
      "op-1",
    ]);
    expect(byOperation.get("op-1")).toBe(valid);
  });
});
