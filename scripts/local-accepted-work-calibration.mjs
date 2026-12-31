// Hardware-independent, opt-in comparison of independently collected task evidence.
// This is not a scheduler, model router, resource reservation, or telemetry source.
import * as NodeFS from "node:fs";
import * as NodeURL from "node:url";
import * as NodePath from "node:path";
const MAX_BYTES = 1024 * 1024;
const MAX_TASKS = 128;
const MAX_PAIRS = 16;
const modes = new Set([
  "concurrency",
  "batching",
  "prefix-cache",
  "context-budget",
  "tool-exposure",
  "retry-policy",
  "model",
  "backend",
]);
const arms = ["baseline", "candidate"];
const require = (ok, message) => {
  if (!ok) throw new Error(message);
};
const exact = (obj, keys) =>
  require(obj !== null &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length &&
    keys.every((k) => Object.hasOwn(obj, k)), "Invalid evidence fields");
const int = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
const sha = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const id = (x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x);
const ms = (x) => typeof x === "number" && Number.isFinite(x) && x > 0 && x <= 86_400_000;
const round = (x) => Math.round(x * 10000) / 10000;
const p95 = (xs) => xs.toSorted((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1];

function armEvidence(run, roster, minHeadroomMiB, expectedConfig, seenRuns) {
  exact(run, [
    "runSha",
    "configurationSha",
    "wallMs",
    "resourceHeadroomMiB",
    "tasks",
    "evidenceComplete",
  ]);
  require(sha(run.runSha) &&
    !seenRuns.has(run.runSha) &&
    run.configurationSha === expectedConfig, "Replayed or wrong-configuration evidence");
  seenRuns.add(run.runSha);
  require(ms(run.wallMs) &&
    typeof run.evidenceComplete === "boolean", "Invalid run duration or completeness");
  require(run.resourceHeadroomMiB === null ||
    int(run.resourceHeadroomMiB, 0, 2 ** 30), "Invalid observed resource headroom");
  require(Array.isArray(run.tasks) && run.tasks.length === roster.length, "Missing task roster");
  const cases = new Map();
  for (const t of run.tasks) {
    exact(t, ["id", "status", "elapsedMs", "attempts", "generatedTokens"]);
    require(id(t.id) &&
      roster.includes(t.id) &&
      !cases.has(t.id), "Unknown or duplicate task identity");
    require(["accepted", "rejected", "unknown"].includes(t.status) &&
      ms(t.elapsedMs) &&
      t.elapsedMs <= run.wallMs, "Invalid verified task outcome or elapsed");
    require(int(t.attempts, 1, 128) &&
      (t.generatedTokens === null ||
        int(t.generatedTokens, 0, 2 ** 31 - 1)), "Invalid actual attempt or usage");
    cases.set(t.id, t);
  }
  return {
    cases,
    wallMs: run.wallMs,
    headroom: run.resourceHeadroomMiB,
    resourceOK: run.resourceHeadroomMiB !== null && run.resourceHeadroomMiB >= minHeadroomMiB,
    complete:
      run.evidenceComplete &&
      run.tasks.every((t) => t.status !== "unknown" && t.generatedTokens !== null),
  };
}

export function compareAcceptedWork(report) {
  exact(report, [
    "version",
    "variable",
    "fixtureSha",
    "acceptanceSha",
    "resourceDomainSha",
    "baselineConfigSha",
    "candidateConfigSha",
    "taskIds",
    "minimumHeadroomMiB",
    "maxP95Ms",
    "minimumGainPercent",
    "pairs",
  ]);
  require(report.version === "accepted-work-v1" &&
    modes.has(report.variable), "Unsupported comparison");
  require(sha(report.fixtureSha) &&
    sha(report.acceptanceSha) &&
    sha(report.resourceDomainSha) &&
    sha(report.baselineConfigSha) &&
    sha(report.candidateConfigSha) &&
    report.baselineConfigSha !==
      report.candidateConfigSha, "Missing or ambiguous frozen experiment identities");
  require(Array.isArray(report.taskIds) &&
    report.taskIds.length >= 1 &&
    report.taskIds.length <= MAX_TASKS &&
    report.taskIds.every(id) &&
    new Set(report.taskIds).size === report.taskIds.length, "Invalid frozen task roster");
  require(int(report.minimumHeadroomMiB, 0, 2 ** 30) &&
    ms(report.maxP95Ms) &&
    int(report.minimumGainPercent, 1, 100), "Invalid explicit comparison bounds");
  require(Array.isArray(report.pairs) &&
    report.pairs.length >= 2 &&
    report.pairs.length <= MAX_PAIRS, "Require at least two counterbalanced pairs");
  const stats = Object.fromEntries(
    arms.map((arm) => [
      arm,
      {
        accepted: 0,
        rejected: 0,
        unknown: 0,
        wallMs: 0,
        attempts: 0,
        generatedTokens: 0,
        unknownUsage: 0,
        latencies: [],
        minHeadroomMiB: null,
        headroomUnknown: false,
      },
    ]),
  );
  const blockers = new Set(),
    seenRuns = new Set();
  let prevOrder = null,
    regressions = 0;
  for (const pair of report.pairs) {
    exact(pair, ["order", "baseline", "candidate"]);
    require(["AB", "BA"].includes(pair.order) &&
      pair.order !== prevOrder, "Pairs must alternate AB/BA to reduce ordering bias");
    prevOrder = pair.order;
    const observed = Object.fromEntries(
      arms.map((arm) => [
        arm,
        armEvidence(
          pair[arm],
          report.taskIds,
          report.minimumHeadroomMiB,
          arm === "baseline" ? report.baselineConfigSha : report.candidateConfigSha,
          seenRuns,
        ),
      ]),
    );
    for (const arm of arms) {
      const v = observed[arm],
        s = stats[arm];
      s.wallMs += v.wallMs;
      if (!v.complete) blockers.add("incomplete or unknown evidence");
      if (!v.resourceOK) blockers.add("memory headroom unknown or insufficient");
      if (v.headroom === null) s.headroomUnknown = true;
      else
        s.minHeadroomMiB =
          s.minHeadroomMiB === null ? v.headroom : Math.min(s.minHeadroomMiB, v.headroom);
      for (const t of v.cases.values()) {
        s[t.status]++;
        s.attempts += t.attempts;
        s.latencies.push(t.elapsedMs);
        if (t.generatedTokens === null) s.unknownUsage++;
        else s.generatedTokens += t.generatedTokens;
      }
    }
    for (const t of report.taskIds)
      if (
        observed.baseline.cases.get(t).status === "accepted" &&
        observed.candidate.cases.get(t).status !== "accepted"
      )
        regressions++;
  }
  if (regressions) blockers.add("candidate failed a baseline-accepted case");
  const summary = Object.fromEntries(
    arms.map((arm) => {
      const s = stats[arm],
        latency = p95(s.latencies);
      if (arm === "candidate" && latency > report.maxP95Ms)
        blockers.add("candidate p95 exceeds policy");
      return [
        arm,
        {
          accepted: s.accepted,
          rejected: s.rejected,
          unknown: s.unknown,
          wallMs: s.wallMs,
          acceptedPerSecond: round(s.accepted / (s.wallMs / 1000)),
          p95TaskMs: latency,
          actualAttempts: s.attempts,
          actualGeneratedTokens: s.unknownUsage ? null : s.generatedTokens,
          unknownUsage: s.unknownUsage,
          minObservedHeadroomMiB: s.headroomUnknown ? null : s.minHeadroomMiB,
        },
      ];
    }),
  );
  const a = stats.baseline,
    b = stats.candidate;
  const gain =
    a.accepted === 0 ? null : 100 * (b.accepted / b.wallMs / (a.accepted / a.wallMs) - 1);
  if (gain === null) blockers.add("baseline has no accepted work");
  if (gain !== null && gain < report.minimumGainPercent)
    blockers.add("accepted-work throughput gain below explicit minimum");
  return {
    version: "accepted-work-summary-v1",
    variable: report.variable,
    pairs: report.pairs.length,
    tasksPerPair: report.taskIds.length,
    arms: summary,
    baselineAcceptedRegressions: regressions,
    acceptedPerSecondGainPercent: gain === null ? null : round(gain),
    status: blockers.size ? "review-required" : "candidate-worth-further-validation",
    blockers: [...blockers],
    notPromotion: true,
  };
}

function main() {
  const args = process.argv.slice(2);
  require(args.length ===
    1, "Usage: node scripts/local-accepted-work-calibration.mjs REDACTED_EVIDENCE.json");
  const fd = NodeFS.openSync(args[0], "r");
  let bytes;
  try {
    const info = NodeFS.fstatSync(fd);
    require(info.isFile() &&
      info.size > 0 &&
      info.size <= MAX_BYTES, "Invalid bounded evidence file");
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let used = 0,
      count;
    while (
      used < buffer.length &&
      (count = NodeFS.readSync(fd, buffer, used, buffer.length - used, null)) > 0
    )
      used += count;
    require(used === info.size && used <= MAX_BYTES, "Evidence changed or exceeded size cap");
    bytes = buffer.subarray(0, used);
  } finally {
    NodeFS.closeSync(fd);
  }
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  console.log(JSON.stringify(compareAcceptedWork(value), null, 2));
}
if (
  process.argv[1] &&
  import.meta.url === NodeURL.pathToFileURL(NodePath.resolve(process.argv[1])).href
) {
  try {
    main();
  } catch {
    console.error("Calibration refused: invalid or incomplete comparison input.");
    process.exitCode = 2;
  }
}
