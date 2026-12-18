import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AUDIT_ACTIONS, type AuditMetadata, createAuditLog } from "./audit.js";

const temporaryDirectories: string[] = [];

function createTemporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "xpi-memo-audit-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, {
      force: true,
      recursive: true,
    });
  }
});

describe("bounded T1 audit metadata", () => {
  it("supports all governed operation actions", () => {
    expect(AUDIT_ACTIONS).toEqual([
      "write",
      "candidate",
      "confirmation",
      "deletion",
      "rejection",
      "recall",
      "fallback",
      "feedback",
      "sleep-authorization",
      "cross-layer-promotion",
      "extraction",
      "tool-verified",
      "tool-verification-failed",
      "candidate-auto-admitted",
      "candidate-rescan",
      "mental-model",
    ]);
  });
  it("serializes tool-verified verification evidence (task 7.1)", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");

    const writer = createAuditLog({
      statePath,
    });
    writer.record("tool-verified", {
      candidateId: "candidate-1",
      filePath: "AGENTS.md",
      kind: "project_gene",
      matchedLine: "Pi 直接加载 src/index.ts TypeScript 源码。",
      scope: "project",
      status: "stored",
    });

    // A fresh instance proves the entry survives the JSON round-trip,
    // including the bounded-metadata allowlist filter.
    const reader = createAuditLog({
      statePath,
    });
    const entry = reader
      .list()
      .find((candidate) => candidate.action === "tool-verified");
    expect(entry).toBeDefined();
    expect(entry?.metadata.candidateId).toBe("candidate-1");
    expect(entry?.metadata.filePath).toBe("AGENTS.md");
    expect(entry?.metadata.matchedLine).toContain("src/index.ts");
    expect(Number.isNaN(Date.parse(entry?.timestamp ?? ""))).toBe(false);
  });

  it("serializes tool-verification-failed reasons (task 7.2)", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");

    const writer = createAuditLog({
      statePath,
    });
    writer.record("tool-verification-failed", {
      candidateId: "candidate-2",
      kind: "project_gene",
      reason: "no-match",
      scope: "project",
    });

    const reader = createAuditLog({
      statePath,
    });
    const entry = reader
      .list()
      .find((candidate) => candidate.action === "tool-verification-failed");
    expect(entry).toBeDefined();
    expect(entry?.metadata.candidateId).toBe("candidate-2");
    expect(entry?.metadata.reason).toBe("no-match");
  });

  it.each(AUDIT_ACTIONS)("records bounded metadata for %s", (action) => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    const audit = createAuditLog({
      statePath,
    });

    audit.record(action, {
      bank: "default",
      fallback: false,
      kind: "project_gene",
      reason: "bounded-reason",
      scope: "global",
      status: "completed",
      trigger: "explicit-user",
    });

    expect(audit.list()[0]).toMatchObject({
      action,
      metadata: {
        bank: "default",
        fallback: false,
        kind: "project_gene",
        reason: "bounded-reason",
        scope: "global",
        status: "completed",
        trigger: "explicit-user",
      },
    });
  });

  it("records safe metadata without raw payload fields", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    const audit = createAuditLog({
      statePath,
      maxEntries: 10,
    });
    const metadata: AuditMetadata = {
      bank: "project-p-0123456789ab",
      fallback: true,
      kind: "project_gene",
      reason: "embedding-unavailable",
      scope: "global",
      status: "completed",
    };

    audit.record("fallback", metadata);

    expect(audit.list()).toEqual([
      expect.objectContaining({
        action: "fallback",
        metadata,
      }),
    ]);
    const persisted = readFileSync(statePath, "utf8");
    expect(persisted).toContain("embedding-unavailable");
    expect(persisted).not.toContain("content");
    expect(persisted).not.toContain("query");
    expect(persisted).not.toContain("token");
  });

  it("ignores raw payload fields and keeps only the metadata allowlist", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    const audit = createAuditLog({
      statePath,
    });

    audit.record("rejection", {
      content: "api_key=must-not-appear",
      query: "secret query must-not-appear",
      rawPayload: "raw output must-not-appear",
      reason: "secret-like-content",
      token: "token must-not-appear",
    } as AuditMetadata & Record<string, unknown>);

    const serialized = JSON.stringify(audit.list());
    expect(serialized).toContain("secret-like-content");
    expect(serialized).not.toContain("must-not-appear");
  });

  it("bounds audit history by removing the oldest metadata entry", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    const audit = createAuditLog({
      maxEntries: 2,
      statePath,
    });

    audit.record("write", {
      status: "first",
    });
    audit.record("recall", {
      status: "second",
    });
    audit.record("fallback", {
      status: "third",
    });

    expect(audit.list()).toHaveLength(2);
    expect(audit.list().map(({ metadata }) => metadata.status)).toEqual([
      "second",
      "third",
    ]);
  });

  it("does not create an audit file until the first event", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    createAuditLog({
      statePath,
    });

    expect(existsSync(statePath)).toBe(false);
  });
  it("loads a pre-existing audit file and continues appending (task 7.2)", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    // Simulate a historical v1 audit file written before this change: an old
    // action and minimal metadata, no new fields.
    writeFileSync(
      statePath,
      JSON.stringify({
        version: 1,
        entries: [
          {
            action: "write",
            timestamp: "2024-01-01T00:00:00.000Z",
            metadata: {
              bank: "default",
              kind: "global_preference",
              status: "stored",
            },
          },
        ],
      }),
    );

    const audit = createAuditLog({
      statePath,
    });
    expect(audit.list()).toHaveLength(1);
    expect(audit.list()[0]).toEqual({
      action: "write",
      timestamp: "2024-01-01T00:00:00.000Z",
      metadata: {
        bank: "default",
        kind: "global_preference",
        status: "stored",
      },
    });

    audit.record("rejection", {
      identity: "uninitialized",
      kind: "project_decision",
      outcome: "rejected",
      reason: "project-identity-required",
      scope: "project",
    });
    expect(audit.list()).toHaveLength(2);
    expect(audit.list()[1]?.metadata.reason).toBe("project-identity-required");
  });

  // Two log handles exist per extension instance (the hook-scoped one and the
  // runtime one), so a stale in-memory snapshot must never clobber records the
  // other handle just wrote.
  it("converges when two log handles append to the same file", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    const first = createAuditLog({
      statePath,
    });
    const second = createAuditLog({
      statePath,
    });

    first.record("write", {
      kind: "global_preference",
    });
    second.record("mental-model", {
      definitionId: "user-working-style",
      outcome: "refreshed",
      status: "refreshed",
    });
    first.record("recall", {
      resultCount: 1,
    });

    const onDisk = JSON.parse(readFileSync(statePath, "utf8")) as {
      entries: Array<{
        action: string;
      }>;
    };
    expect(onDisk.entries.map((entry) => entry.action)).toEqual([
      "write",
      "mental-model",
      "recall",
    ]);
  });

  it("round-trips a recall delivery summary and keeps legacy entries readable (task 2.4)", () => {
    const statePath = join(createTemporaryDirectory(), "audit.json");
    const summary = {
      durationMs: 42,
      failedQueryCount: 0,
      finalCount: 0,
      mergedCount: 0,
      outcome: "empty" as const,
      queryCount: 2,
      rawHitCount: 0,
      succeededQueryCount: 2,
      version: 1 as const,
      projections: [
        {
          budgetChars: 900,
          reason: "absent",
          scope: "global" as const,
          status: "omitted" as const,
        },
        {
          budgetChars: 900,
          scope: "project" as const,
          status: "unavailable" as const,
        },
      ],
    };
    const writer = createAuditLog({
      statePath,
    });
    writer.record("recall", {
      operationId: "op-new",
      recallDeliverySummary: summary,
      resultCount: 0,
    });
    // A legacy-shaped entry written by an older reader path stays intact.
    writer.record("recall", {
      operationId: "op-old",
      resultCount: 3,
    });

    const reloaded = createAuditLog({
      statePath,
    });
    const entries = reloaded.list();
    expect(entries).toHaveLength(2);
    expect(entries[0]?.metadata.recallDeliverySummary).toEqual(summary);
    expect(entries[0]?.metadata.resultCount).toBe(0);
    expect(entries[1]?.metadata.recallDeliverySummary).toBeUndefined();
    expect(entries[1]?.metadata.resultCount).toBe(3);

    // Re-appending after reload must not strip the nested summary.
    reloaded.record("write", {
      kind: "global_preference",
      status: "stored",
    });
    const again = createAuditLog({
      statePath,
    }).list();
    expect(again[0]?.metadata.recallDeliverySummary).toEqual(summary);
  });
});
