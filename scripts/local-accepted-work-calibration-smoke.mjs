import * as NodeTest from "node:test";
import * as NodeAssert from "node:assert/strict";
import { compareAcceptedWork } from "./local-accepted-work-calibration.mjs";
const sha = "a".repeat(64);
function report() {
  let sequence = 0;
  const run = (wallMs, configurationSha, headroom = 512) => ({
    runSha: String(++sequence).padStart(64, "0"),
    configurationSha,
    wallMs,
    resourceHeadroomMiB: headroom,
    evidenceComplete: true,
    tasks: [
      { id: "one", status: "accepted", elapsedMs: wallMs * 0.8, attempts: 1, generatedTokens: 40 },
      { id: "two", status: "accepted", elapsedMs: wallMs * 0.9, attempts: 1, generatedTokens: 50 },
    ],
  });
  return {
    version: "accepted-work-v1",
    variable: "concurrency",
    fixtureSha: sha,
    acceptanceSha: sha,
    resourceDomainSha: sha,
    baselineConfigSha: "b".repeat(64),
    candidateConfigSha: "c".repeat(64),
    taskIds: ["one", "two"],
    minimumHeadroomMiB: 256,
    maxP95Ms: 2000,
    minimumGainPercent: 5,
    pairs: [
      { order: "AB", baseline: run(1000, "b".repeat(64)), candidate: run(800, "c".repeat(64)) },
      { order: "BA", baseline: run(1000, "b".repeat(64)), candidate: run(800, "c".repeat(64)) },
    ],
  };
}
NodeTest.test(
  "matched observed accepted-work gain is separate from raw tokens and never promotes",
  () => {
    const v = compareAcceptedWork(report());
    NodeAssert.equal(v.status, "candidate-worth-further-validation");
    NodeAssert.equal(v.notPromotion, true);
    NodeAssert.equal(v.acceptedPerSecondGainPercent, 25);
    NodeAssert.equal(v.arms.baseline.accepted, 4);
    NodeAssert.equal(v.arms.candidate.actualGeneratedTokens, 180);
    NodeAssert.equal(v.arms.candidate.p95TaskMs, 720);
  },
);
NodeTest.test("quality regression blocks despite faster aggregate throughput", () => {
  const r = report();
  r.pairs[0].candidate.tasks[0].status = "rejected";
  r.pairs[0].candidate.wallMs = 750;
  r.pairs[0].candidate.tasks[0].elapsedMs = 600;
  r.pairs[0].candidate.tasks[1].elapsedMs = 675;
  const v = compareAcceptedWork(r);
  NodeAssert.equal(v.status, "review-required");
  NodeAssert.equal(v.baselineAcceptedRegressions, 1);
});
NodeTest.test(
  "unknown usage, outcome or headroom never converted to a favorable recommendation",
  () => {
    const r = report();
    r.pairs[0].candidate.tasks[0].generatedTokens = null;
    r.pairs[0].candidate.tasks[1].status = "unknown";
    r.pairs[1].candidate.resourceHeadroomMiB = null;
    const v = compareAcceptedWork(r);
    NodeAssert.equal(v.status, "review-required");
    NodeAssert.equal(v.arms.candidate.actualGeneratedTokens, null);
    NodeAssert.equal(v.arms.candidate.minObservedHeadroomMiB, null);
    NodeAssert.equal(v.arms.candidate.unknownUsage, 1);
  },
);
NodeTest.test(
  "explicit resource reserve, p95, gain and completion limits block independently",
  () => {
    for (const change of [
      (r) => (r.pairs[0].candidate.resourceHeadroomMiB = 255),
      (r) => (r.maxP95Ms = 700),
      (r) => (r.minimumGainPercent = 30),
      (r) => (r.pairs[0].candidate.evidenceComplete = false),
    ]) {
      const r = report();
      change(r);
      NodeAssert.equal(compareAcceptedWork(r).status, "review-required");
    }
  },
);
NodeTest.test("counterbalance, roster, numeric and content fields fail closed", () => {
  for (const change of [
    (r) => (r.pairs[1].order = "AB"),
    (r) => r.taskIds.push("one"),
    (r) => r.pairs[0].baseline.tasks.pop(),
    (r) => (r.pairs[0].candidate.tasks[1].id = "one"),
    (r) => (r.pairs[0].candidate.wallMs = Infinity),
    (r) => (r.pairs[0].candidate.tasks[0].elapsedMs = 9999),
    (r) => (r.pairs[0].candidate.tasks[0].prompt = "private"),
    (r) => (r.variable = "other"),
    (r) => (r.fixtureSha = "nope"),
    (r) => (r.pairs[1].baseline.runSha = r.pairs[0].baseline.runSha),
    (r) => (r.pairs[0].candidate.configurationSha = r.baselineConfigSha),
  ]) {
    const r = report();
    change(r);
    NodeAssert.throws(() => compareAcceptedWork(r));
  }
});
