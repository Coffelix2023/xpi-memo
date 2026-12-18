/** Opt-in paired replay: real backend, restored private snapshot, no model inference. */
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import { runMnemosyne } from "../src/cli.js";
import currentRegister from "../src/index.js";

const STATUS_LINE = /^✦[^\n]*\n?/;
const root = process.env.XPI_MEMO_REPLAY_ROOT;
const template =
  "restore project context decisions constraints preferences unfinished work";
type Handler = (event: unknown, context: ExtensionContext) => unknown;
interface Sample {
  contentDigest: string;
  finalCount: number;
  pair: number;
  projectionChars: number;
  rawHits: number;
  recallCalls: number;
  stages: Record<string, number>;
  totalMs: number;
  version: string;
}

it.skipIf(!root)(
  "replays paired versions on identical restored inventory",
  async () => {
    if (!root) return;
    const baseline = await import(`${root}/old/src/index.ts`);
    const samples: Sample[] = [];
    const previousTiming = process.env.XPI_MEMO_TIMING_FILE;
    try {
      // Warm up both code paths; every invocation still starts fresh backend processes.
      for (let pair = -2; pair < 30; pair += 1) {
        const versions =
          pair % 2 === 0
            ? [
                "before",
                "after",
              ]
            : [
                "after",
                "before",
              ];
        for (const version of versions) {
          const dir = mkdtempSync(join(tmpdir(), "memo-paired-"));
          try {
            cpSync(join(root, "snapshot"), dir, {
              recursive: true,
            });
            mkdirSync(join(dir, "config"));
            const timing = join(dir, "timing.jsonl");
            process.env.XPI_MEMO_TIMING_FILE = timing;
            const hooks = new Map<string, Handler>();
            const context = {
              cwd: process.cwd(),
              mode: "rpc",
              ui: {
                confirm: async () => false,
                notify() {},
                select: async () => undefined,
                setStatus() {},
                setWidget() {},
              },
            } as unknown as ExtensionContext;
            let recallCalls = 0;
            let rawHits = 0;
            const register = version === "before" ? baseline.default : currentRegister;
            register(
              {
                on: (name: string, handler: Handler) => hooks.set(name, handler),
                registerCommand() {},
                registerTool() {},
              } as unknown as ExtensionAPI,
              {
                env: {
                  XDG_CONFIG_HOME: join(dir, "config"),
                  XPI_MEMO_DATA_DIR: dir,
                  XPI_MEMO_MENTAL_MODEL_SYNTHESIS_ENABLED: "false",
                  XPI_MEMO_OFFLINE_EXTRACTION_ENABLED: "false",
                  XPI_MEMO_RECALL_POLICY: "active",
                },
                resolveProjectIdentity: () => ({
                  id: "p-c90b8e5d790c",
                  label: "replay",
                }),
                run: async (
                  args: string[],
                  options: {
                    bank?: string;
                    dataDir?: string;
                  },
                ) => {
                  const result = await runMnemosyne(args, {
                    ...options,
                    env: {
                      ...process.env,
                      MNEMOSYNE_NO_EMBEDDINGS: "1",
                    },
                  });
                  if (args[0] === "recall") {
                    recallCalls += 1;
                    const parsed = JSON.parse(result);
                    rawHits += (Array.isArray(parsed) ? parsed : (parsed.results ?? []))
                      .length;
                  }
                  return result;
                },
              },
            );
            // biome-ignore lint/performance/noAwaitInLoops: paired replay must finish each restored sample in order.
            await hooks.get("input")?.(
              {
                source: "interactive",
                text: "hello",
                type: "input",
              },
              context,
            );
            const started = performance.now();
            const result = (await hooks.get("before_agent_start")?.(
              {
                messageType: "user",
                prompt: template,
                type: "before_agent_start",
              },
              context,
            )) as
              | {
                  message?: {
                    content?: string;
                  };
                }
              | undefined;
            const totalMs = performance.now() - started;
            const entries = JSON.parse(
              readFileSync(join(dir, "audit.json"), "utf8"),
            ).entries;
            const recalls = entries.filter(
              (entry: { action: string }) => entry.action === "recall",
            );
            const mental = entries.filter(
              (entry: { action: string }) => entry.action === "mental-model",
            );
            const stages = JSON.parse(readFileSync(timing, "utf8").trim()).stages;
            const content = (result?.message?.content ?? "").replace(STATUS_LINE, "");
            expect(recallCalls).toBe(4);
            expect(recalls).toHaveLength(2);
            expect(
              recalls.every(
                (entry: {
                  metadata: {
                    backend: string;
                  };
                }) => entry.metadata.backend === "mnemosyne",
              ),
            ).toBe(true);
            const sample: Sample = {
              version,
              pair,
              totalMs: Math.round(totalMs * 100) / 100,
              stages,
              recallCalls,
              rawHits,
              contentDigest: createHash("sha256").update(content).digest("hex"),
              finalCount: recalls[0].metadata.resultCount,
              projectionChars: mental.reduce(
                (
                  n: number,
                  entry: {
                    metadata: {
                      chars?: number;
                    };
                  },
                ) => n + (entry.metadata.chars ?? 0),
                0,
              ),
            };
            if (pair >= 0) samples.push(sample);
          } finally {
            rmSync(dir, {
              force: true,
              recursive: true,
            });
          }
        }
      }
      for (let pair = 0; pair < 30; pair += 1) {
        const [left, right] = samples.filter((sample) => sample.pair === pair);
        expect(left).toBeDefined();
        expect(right).toBeDefined();
        expect(left?.contentDigest).toBe(right?.contentDigest);
        expect(left?.rawHits).toBe(right?.rawHits);
        expect(left?.finalCount).toBe(right?.finalCount);
        expect(left?.projectionChars).toBe(right?.projectionChars);
      }
      writeFileSync(
        join(root, "paired-results.json"),
        JSON.stringify(
          {
            embeddingMode: "disabled-in-every-cli-child",
            pairedContentMatches: true,
            protocol:
              "30 pairs, AB/BA alternating, 2 warm-up pairs excluded, restored snapshot per call, fresh backend processes, warm OS cache",
            samples: samples.map(
              ({ contentDigest: _contentDigest, ...sample }) => sample,
            ),
          },
          null,
          2,
        ),
      );
    } finally {
      if (previousTiming === undefined) delete process.env.XPI_MEMO_TIMING_FILE;
      else process.env.XPI_MEMO_TIMING_FILE = previousTiming;
    }
  },
  120_000,
);
