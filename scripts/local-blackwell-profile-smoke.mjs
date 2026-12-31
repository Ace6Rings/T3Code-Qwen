import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";
import {
  buildProfile,
  describeCudaArchitecture,
  launchArgs,
  launchBlockers,
  parseAvailableRAM,
  parseComputeMiB,
  parseGpuCsv,
  verifyLlamaMetadata,
} from "./local-blackwell-profile.mjs";

const CSV = "0, GPU-0000-abcd, NVIDIA GeForce RTX 5070 Laptop GPU, 12.0, 12231, 11000, 620.85.02";
const gpu = parseGpuCsv(CSV)[0];
const profile = buildProfile({ engine: "llama", model: "qwen-local", slots: 4 });
const args = { modelPath: "/models/qwen.gguf", keyFile: "/private/key" };
const asValue = (argv, flag) => argv[argv.indexOf(flag) + 1];

NodeTest.test("GPU telemetry is explicit, selected by ordinal and rejects malformed values", () => {
  NodeAssert.equal(gpu.totalMiB, 12231);
  NodeAssert.equal(gpu.capability, "12.0");
  NodeAssert.equal(gpu.freeMiB, 11000);
  NodeAssert.equal(parseGpuCsv(CSV + "\n" + CSV.replace("0, GPU-0000", "1, GPU-0001")).length, 2);
  NodeAssert.throws(() => parseGpuCsv(CSV + "\n" + CSV), /Duplicate/);
  NodeAssert.throws(() => parseGpuCsv(CSV.replace("11000", "13200")), /VRAM free/);
  NodeAssert.throws(() => parseGpuCsv(CSV.replace("12.0", "N/A")), /capability/);
  NodeAssert.throws(() => parseGpuCsv(""), /telemetry/);
});

NodeTest.test("RAM and per-GPU compute allocations fail closed on unknown telemetry", () => {
  NodeAssert.equal(parseAvailableRAM("MemTotal: 32000000 kB\nMemAvailable: 22369621 kB\n"), 21845);
  NodeAssert.equal(
    parseComputeMiB("GPU-0000-abcd, 128\nGPU-0000-abcd, 3560\nGPU-0001-abcd, 4000", gpu.uuid),
    3688,
  );
  NodeAssert.equal(parseComputeMiB("", gpu.uuid), 0);
  NodeAssert.throws(() => parseComputeMiB("GPU-0000-abcd, N/A", gpu.uuid), /compute process/);
  NodeAssert.throws(() => parseAvailableRAM("MemFree: 22369621 kB"), /MemAvailable/);
});

NodeTest.test(
  "llama uses total context = slots times per-slot context, exact model, no context shrink",
  () => {
    NodeAssert.equal(profile.contextPerSlot, 4096);
    NodeAssert.equal(profile.totalContext, 16384);
    NodeAssert.equal(profile.t3Model, "blackwell-local/qwen-local");
    NodeAssert.equal(profile.outputLimit, 768);
    NodeAssert.equal(profile.inputLimit, 3200);
    const argv = launchArgs(profile, args);
    NodeAssert.equal(asValue(argv, "-c"), "16384");
    NodeAssert.equal(asValue(argv, "-np"), "4");
    NodeAssert.equal(asValue(argv, "--n-gpu-layers"), "all");
    NodeAssert.equal(asValue(argv, "--reasoning-budget"), "0");
    NodeAssert.equal(asValue(argv, "--fit"), "off");
    NodeAssert.ok(argv.includes("--no-context-shift"));
    NodeAssert.equal(asValue(argv, "--host"), "127.0.0.1");
    NodeAssert.equal(asValue(argv, "--api-key-file"), args.keyFile);
    NodeAssert.ok(!argv.includes("--api-key"));
    NodeAssert.equal(asValue(argv, "--cache-type-k"), "bf16");
    NodeAssert.equal(asValue(argv, "--cache-type-v"), "bf16");
    const single = buildProfile({ engine: "llama", model: "qwen-local", slots: 1 });
    NodeAssert.equal(single.totalContext, 4096);
    const standard = buildProfile({ engine: "llama", model: "qwen-local" });
    NodeAssert.equal(standard.slots, 16);
    NodeAssert.equal(standard.totalContext, 65536);
    NodeAssert.equal(standard.minFreeVRAMMiB, 8704);
    NodeAssert.equal(
      buildProfile({ engine: "llama", model: "q", slots: 24 }).minFreeVRAMMiB,
      10240,
    );
  },
);

NodeTest.test(
  "Basalt uses one compact slot, disk-backed PLE and reserve, not llama slot arithmetic",
  () => {
    const basalt = buildProfile({ engine: "basalt", model: "org/qwen4:iq4", port: 8080 });
    NodeAssert.equal(basalt.contextPerSlot, 8192);
    NodeAssert.equal(basalt.totalContext, 8192);
    const argv = launchArgs(basalt, {
      modelPath: "/models/qwen.basalt",
      keyFile: args.keyFile,
      python: "/local/venv/bin/python",
    });
    NodeAssert.equal(argv[0], "serve");
    NodeAssert.equal(asValue(argv, "--kv"), "int8");
    NodeAssert.equal(asValue(argv, "--max-context"), "8192");
    NodeAssert.equal(asValue(argv, "--max-running"), "1");
    NodeAssert.equal(asValue(argv, "--ple-io"), "direct");
    NodeAssert.equal(asValue(argv, "--vram-reserve-mib"), "2048");
    NodeAssert.throws(
      () => buildProfile({ engine: "basalt", model: "q", slots: 4 }),
      /Basalt slot/,
    );
  },
);

NodeTest.test("invalid model aliases, paths, ports and unmeasured slot counts are refused", () => {
  for (const model of ["*", "qwen\nlocal", "https://example.org"]) {
    NodeAssert.throws(() => buildProfile({ engine: "llama", model }), /model alias/);
  }
  NodeAssert.throws(() => buildProfile({ engine: "llama", model: "q", slots: 3 }), /slot tiers/);
  NodeAssert.throws(() => buildProfile({ engine: "llama", model: "q", port: 80 }), /port/);
  NodeAssert.throws(() => launchArgs(profile, { ...args, modelPath: "qwen.gguf" }), /absolute/);
  NodeAssert.throws(() => launchArgs(profile, { ...args, modelPath: "/model.basalt" }), /GGUF/);
});

NodeTest.test(
  "GPU and host headroom guard refuses an overlapping managed model or unsupported GPU",
  () => {
    NodeAssert.deepEqual(launchBlockers(profile, gpu, 24576, 128), []);
    NodeAssert.match(launchBlockers(profile, { ...gpu, freeMiB: 6500 }, 24576, 128)[0], /VRAM/);
    NodeAssert.match(launchBlockers(profile, gpu, 8191, 128)[0], /RAM/);
    NodeAssert.match(launchBlockers(profile, gpu, 24576, 3688)[0], /allocation/);
    NodeAssert.match(
      launchBlockers(profile, { ...gpu, capability: "8.9" }, 24576, 0)[0],
      /Blackwell/,
    );
    const basalt = buildProfile({ engine: "basalt", model: "q" });
    NodeAssert.equal(launchBlockers(basalt, gpu, 20479, 0).length, 1);
    NodeAssert.equal(launchBlockers(basalt, { ...gpu, freeMiB: 10751 }, 20480, 0).length, 1);
    const large = buildProfile({ engine: "llama", model: "q", slots: 16 });
    NodeAssert.match(launchBlockers(large, { ...gpu, freeMiB: 8703 }, 24576, 128)[0], /VRAM/);
  },
);

function metadata() {
  return {
    health: { status: "ok" },
    props: {
      model_alias: "qwen-local",
      total_slots: 4,
      default_generation_settings: { n_ctx: 4096 },
    },
    models: { data: [{ id: "qwen-local" }] },
    slots: [0, 1, 2, 3].map((id) => ({ id, n_ctx: 4096, is_processing: id === 2 })),
  };
}

NodeTest.test(
  "health, model identity, actual slot size and idle status rather than assumed total context",
  () => {
    NodeAssert.deepEqual(verifyLlamaMetadata(profile, metadata()), {
      configuredSlots: 4,
      contextPerSlot: 4096,
      idleSlots: 3,
      suggestedMaxConcurrentIndependentRequests: 3,
    });
    const bad = metadata();
    bad.slots[1].n_ctx = 16384;
    NodeAssert.throws(() => verifyLlamaMetadata(profile, bad), /slot identity/);
    const wrong = metadata();
    wrong.models.data[0].id = "another-model";
    NodeAssert.throws(() => verifyLlamaMetadata(profile, wrong), /model list/);
    const mismatch = metadata();
    mismatch.props.total_slots = 8;
    NodeAssert.throws(() => verifyLlamaMetadata(profile, mismatch), /properties/);
    const duplicate = metadata();
    duplicate.slots[2].id = 1;
    NodeAssert.throws(() => verifyLlamaMetadata(profile, duplicate), /slot identity/);
    const unknown = metadata();
    delete unknown.slots[0].is_processing;
    NodeAssert.throws(() => verifyLlamaMetadata(profile, unknown), /activity/);
    const busy = metadata();
    busy.slots.forEach((s) => {
      s.is_processing = true;
    });
    NodeAssert.equal(
      verifyLlamaMetadata(profile, busy).suggestedMaxConcurrentIndependentRequests,
      0,
    );
  },
);

NodeTest.test(
  "architecture labels distinguish SM targets without qualifying untested devices",
  () => {
    NodeAssert.deepEqual(describeCudaArchitecture("12.0"), {
      architecture: "Blackwell",
      smTarget: "sm_120",
      pilotArchitectureMatch: true,
    });
    for (const [cap, target] of [
      ["7.5", "sm_75"],
      ["8.6", "sm_86"],
      ["8.9", "sm_89"],
      ["9.0", "sm_90"],
      ["10.0", "sm_100"],
      ["12.1", "sm_121"],
    ]) {
      NodeAssert.equal(describeCudaArchitecture(cap).smTarget, target);
      NodeAssert.equal(describeCudaArchitecture(cap).pilotArchitectureMatch, false);
      NodeAssert.ok(launchBlockers(profile, { ...gpu, capability: cap }, 32768, 0).length > 0);
    }
    NodeAssert.deepEqual(describeCudaArchitecture("99.9"), {
      architecture: null,
      smTarget: null,
      pilotArchitectureMatch: false,
    });
    NodeAssert.equal(profile.requiredComputeCapability, "12.0");
    NodeAssert.equal(profile.requiredSmTarget, "sm_120");
    NodeAssert.ok(
      launchBlockers(profile, { ...gpu, totalMiB: 8192, freeMiB: 8000 }, 32768, 0).length > 0,
    );
  },
);
