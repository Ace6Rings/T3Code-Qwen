// Dependency-free, opt-in bootstrap for a dedicated local pilot before app installation.
// Does not modify T3/OpenCode settings, install software, or send inference requests.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodeUtil from "node:util";
import { readLocalJson } from "./local-blackwell-http.mjs";

const MIB = 1024 * 1024;
// Conservative launch floors, rounded up from one laptop's observed allocation
// snapshots plus headroom. They are not predictions of all models or peak usage.
const LLAMA_FLOORS = new Map([
  [1, 6656],
  [2, 6656],
  [4, 6656],
  [8, 7680],
  [12, 8192],
  [16, 8704],
  [20, 9728],
  [24, 10240],
]);

// Architecture labels are informational; only the measured SM 12.0 profile is
// eligible for this launcher. A matching SM does not attest model fit or kernels.
const CUDA_ARCHITECTURES = new Map([
  ["7.5", ["Turing", "sm_75"]],
  ["8.0", ["Ampere", "sm_80"]],
  ["8.6", ["Ampere", "sm_86"]],
  ["8.7", ["Ampere", "sm_87"]],
  ["8.9", ["Ada Lovelace", "sm_89"]],
  ["9.0", ["Hopper", "sm_90"]],
  ["10.0", ["Blackwell", "sm_100"]],
  ["10.3", ["Blackwell", "sm_103"]],
  ["12.0", ["Blackwell", "sm_120"]],
  ["12.1", ["Blackwell", "sm_121"]],
]);

/** @param {string} capability Exact native compute capability, not CUDA toolkit version. */
export function describeCudaArchitecture(capability) {
  const known = CUDA_ARCHITECTURES.get(capability);
  return {
    architecture: known?.[0] ?? null,
    smTarget: known?.[1] ?? null,
    // Eligibility is architecture-only, not a hardware qualification or launch permission.
    pilotArchitectureMatch: capability === "12.0",
  };
}

function check(condition, reason) {
  if (!condition) throw new Error(reason);
}

function integer(value, label, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  check(Number.isSafeInteger(n) && n >= min && n <= max, `Invalid ${label}`);
  return n;
}

export function parseGpuCsv(csv) {
  check(typeof csv === "string" && csv.trim(), "No NVIDIA GPU telemetry");
  const rows = csv
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const fields = line.split(",").map((x) => x.trim());
      check(fields.length === 7, "Unexpected nvidia-smi GPU fields");
      const [index, uuid, name, capability, total, free, driver] = fields;
      check(
        /^GPU-[a-f0-9-]+$/i.test(uuid) && name && /^\d+\.\d+(?:\.\d+)?$/.test(driver),
        "Invalid NVIDIA GPU identity",
      );
      check(/^\d+\.\d+$/.test(capability), "Unknown CUDA compute capability");
      const totalMiB = integer(total, "VRAM total", 1);
      return {
        index: integer(index, "GPU index"),
        uuid,
        name,
        capability,
        totalMiB,
        freeMiB: integer(free, "VRAM free", 0, totalMiB),
        driver,
      };
    });
  check(
    new Set(rows.map((x) => x.index)).size === rows.length &&
      new Set(rows.map((x) => x.uuid)).size === rows.length,
    "Duplicate GPU identity",
  );
  return rows;
}

export function parseComputeMiB(csv, gpuUuid) {
  if (!csv.trim()) return 0;
  let used = 0;
  for (const row of csv.trim().split(/\r?\n/)) {
    const fields = row.split(",").map((x) => x.trim());
    check(
      fields.length === 2 && /^GPU-[a-f0-9-]+$/i.test(fields[0]),
      "Unverified NVIDIA compute process telemetry",
    );
    if (fields[0] === gpuUuid) used += integer(fields[1], "compute process VRAM");
  }
  return used;
}

export function parseAvailableRAM(text) {
  const m = /^MemAvailable:\s+(\d+)\s+kB\s*$/m.exec(text);
  check(m, "MemAvailable not available on this Linux host");
  return Math.floor(integer(m[1], "available RAM", 1) / 1024);
}

export function buildProfile({ engine, model, provider = "blackwell-local", port = 8081, slots }) {
  check(engine === "llama" || engine === "basalt", "Choose llama or basalt");
  check(
    typeof model === "string" && /^[\w.:-]+(?:\/[\w.:-]+)*$/.test(model),
    "Invalid exact model alias",
  );
  check(typeof provider === "string" && /^[\w.-]+$/.test(provider), "Invalid provider ID");
  port = integer(port, "port", 1024, 65535);
  slots = integer(slots ?? (engine === "llama" ? 16 : 1), "slots", 1, 24);
  check(
    engine === "llama" ? LLAMA_FLOORS.has(slots) : slots === 1,
    "Only measured llama slot tiers (1/2/4/8/12/16/20/24), or one Basalt slot, are supported",
  );
  const llama = engine === "llama";
  const context = llama ? 4096 : 8192;
  const outputLimit = llama ? 768 : 2048;
  return {
    engine,
    model,
    provider,
    requiredComputeCapability: "12.0",
    requiredSmTarget: "sm_120",
    port,
    slots,
    contextPerSlot: context,
    totalContext: context * slots,
    outputLimit,
    inputLimit: context - outputLimit - 128,
    minFreeVRAMMiB: llama ? LLAMA_FLOORS.get(slots) : 10752,
    minAvailableRAMMiB: llama ? 8192 : 20480,
    reserveVRAMMiB: llama ? 1536 : 2048,
    endpoint: `http://127.0.0.1:${port}/v1`,
    // This is a suggestion for a separate, exact-model T3 provider setting, not a permission grant.
    t3Model: `${provider}/${model}`,
  };
}

export function launchBlockers(profile, gpu, availableRAMMiB, computeMiB) {
  const blockers = [];
  if (gpu.capability !== "12.0")
    blockers.push("Profile requires a discrete Blackwell GPU (SM 12.0)");
  if (gpu.totalMiB < 11000) blockers.push("Profile requires a 12 GiB-class GPU");
  if (gpu.freeMiB < profile.minFreeVRAMMiB)
    blockers.push("Insufficient free VRAM for the conservative launch floor");
  if (availableRAMMiB < profile.minAvailableRAMMiB)
    blockers.push("Insufficient available host RAM");
  // Small desktop CUDA users may be present. Do not contend with another inference model.
  if (computeMiB > 512)
    blockers.push("Another substantial CUDA compute allocation is already resident");
  return blockers;
}

export function launchArgs(profile, { modelPath, keyFile, python }) {
  check(
    NodePath.isAbsolute(modelPath) && NodePath.isAbsolute(keyFile),
    "Model and key must be absolute paths",
  );
  const common = [
    "--alias",
    profile.model,
    "--host",
    "127.0.0.1",
    "--port",
    String(profile.port),
    "--api-key-file",
    keyFile,
  ];
  if (profile.engine === "llama") {
    check(modelPath.toLowerCase().endsWith(".gguf"), "Expected an approved Qwen3.5-4B Q4_K_M GGUF");
    return [
      "-m",
      modelPath,
      ...common,
      "--no-mmproj",
      "--n-gpu-layers",
      "all",
      "--cache-type-k",
      "bf16",
      "--cache-type-v",
      "bf16",
      "-c",
      String(profile.totalContext),
      "-np",
      String(profile.slots),
      "--jinja",
      "--reasoning-budget",
      "0",
      "--no-context-shift",
      "--fit",
      "off",
    ];
  }
  check(
    modelPath.toLowerCase().endsWith(".basalt") && python && NodePath.isAbsolute(python),
    "Expected an approved Qwen4 NVFP4 Basalt pack and absolute Python path",
  );
  return [
    "serve",
    modelPath,
    "--python",
    python,
    ...common,
    "--kv",
    "int8",
    "--max-context",
    String(profile.contextPerSlot),
    "--max-running",
    "1",
    "--ple-io",
    "direct",
    "--spec",
    "8",
    "--vram-reserve-mib",
    String(profile.reserveVRAMMiB),
  ];
}

export function verifyLlamaMetadata(profile, { health, props, models, slots }) {
  check(profile.engine === "llama", "Live metadata validation is only supported for llama-server");
  check(
    health?.status === "ok" && props?.model_alias === profile.model,
    "Wrong or unready local model",
  );
  check(
    Array.isArray(models?.data) && models.data.length === 1 && models.data[0]?.id === profile.model,
    "Local model list does not match the exact configured model",
  );
  check(
    props.total_slots === profile.slots &&
      props.default_generation_settings?.n_ctx === profile.contextPerSlot,
    "Server properties do not match the per-slot context plan",
  );
  check(
    Array.isArray(slots) && slots.length === profile.slots,
    "Server slot count differs from the plan",
  );
  const ids = new Set();
  for (const slot of slots) {
    const id = integer(slot?.id, "slot id");
    check(
      !ids.has(id) &&
        slot.n_ctx === profile.contextPerSlot &&
        typeof slot.is_processing === "boolean",
      "Unverified slot identity, context, or activity",
    );
    ids.add(id);
  }
  const idleSlots = slots.filter((s) => !s.is_processing).length;
  return {
    configuredSlots: slots.length,
    contextPerSlot: profile.contextPerSlot,
    idleSlots,
    // Snapshot only: another client can take a slot before the next request.
    suggestedMaxConcurrentIndependentRequests: idleSlots,
  };
}

function smi(query) {
  return NodeChildProcess.execFileSync("nvidia-smi", [query, "--format=csv,noheader,nounits"], {
    encoding: "utf8",
    timeout: 10000,
    maxBuffer: 32 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function hostTelemetry(index) {
  const gpus = parseGpuCsv(
    smi("--query-gpu=index,uuid,name,compute_cap,memory.total,memory.free,driver_version"),
  );
  const gpu = gpus.find((g) => g.index === index);
  check(gpu, "Requested NVIDIA GPU not found");
  const availableRAMMiB = parseAvailableRAM(NodeFS.readFileSync("/proc/meminfo", "utf8"));
  const computeMiB = parseComputeMiB(smi("--query-compute-apps=gpu_uuid,used_memory"), gpu.uuid);
  return { gpu, availableRAMMiB, computeMiB };
}

export function keyFileContents(path) {
  check(NodePath.isAbsolute(path), "API key file must be an absolute path");
  const stat = NodeFS.lstatSync(path);
  check(
    stat.isFile() &&
      (stat.mode & 0o077) === 0 &&
      stat.uid === process.getuid() &&
      stat.size <= 4096,
    "API key must be an owned, private regular file (0600 or stricter)",
  );
  const key = NodeFS.readFileSync(path, "utf8").trim();
  check(
    /^[A-Za-z0-9._~+/=-]{16,256}$/.test(key),
    "API key file must contain one key, not a config file",
  );
  return key;
}

async function readJson(port, route, key) {
  return readLocalJson(port, route, key, undefined, 3000);
}

async function checkPort(port) {
  return new Promise((resolve, reject) => {
    const test = NodeNet.createServer();
    test.once("error", () => reject(new Error("Requested loopback port is unavailable")));
    test.listen({ host: "127.0.0.1", port, exclusive: true }, () => test.close(resolve));
  });
}

function modelFileCheck(profile, path) {
  const stat = NodeFS.lstatSync(path);
  check(stat.isFile(), "Use the approved regular model file (not a symlink)");
  if (profile.engine === "llama") {
    check(
      stat.size >= 2 * 1024 * MIB && stat.size <= 3.5 * 1024 * MIB,
      "Model size is outside the intended Qwen3.5-4B Q4_K_M tier",
    );
  } else {
    check(
      stat.size >= 20 * 1024 * MIB && stat.size <= 35 * 1024 * MIB,
      "Model size is outside the intended Qwen4-35B-A3B NVFP4 pack tier",
    );
  }
}

function childEnvironment(gpu) {
  const env = {};
  for (const name of ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "LD_LIBRARY_PATH"]) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return { ...env, CUDA_VISIBLE_DEVICES: gpu.uuid };
}

async function main() {
  const { values: args, positionals } = NodeUtil.parseArgs({
    allowPositionals: true,
    options: {
      engine: { type: "string", default: "llama" },
      model: { type: "string" },
      provider: { type: "string", default: "blackwell-local" },
      port: { type: "string", default: "8081" },
      slots: { type: "string" },
      gpu: { type: "string", default: "0" },
      binary: { type: "string" },
      "model-path": { type: "string" },
      "key-file": { type: "string" },
      python: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const mode = positionals[0] ?? "plan";
  if (args.help) {
    console.log(
      "node scripts/local-blackwell-profile.mjs plan|probe|launch --engine llama|basalt --model EXACT_ALIAS --port PORT --slots N --gpu INDEX --key-file ABS_PATH [--binary ABS_PATH --model-path ABS_PATH --python ABS_PATH]",
    );
    return;
  }
  check(
    // oxlint-disable-next-line t3code/no-global-process-runtime -- Pre-install bootstrap runs without app packages.
    NodeOS.platform() === "linux" &&
      positionals.length <= 1 &&
      ["plan", "probe", "launch"].includes(mode),
    "Use plan, probe, or launch on Linux",
  );
  const profile = buildProfile(args);
  const index = integer(args.gpu, "GPU index");
  const { gpu, availableRAMMiB, computeMiB } = hostTelemetry(index);
  const blockers = launchBlockers(profile, gpu, availableRAMMiB, computeMiB);
  // Do not expose UUID (host identity) or any credential in reports.
  const publicGpu = {
    name: gpu.name,
    capability: gpu.capability,
    ...describeCudaArchitecture(gpu.capability),
    driver: gpu.driver,
    totalMiB: gpu.totalMiB,
    freeMiB: gpu.freeMiB,
  };
  const report = {
    profile,
    gpu: publicGpu,
    availableRAMMiB,
    computeAllocatedMiB: computeMiB,
    launchBlockers: blockers,
  };
  if (mode === "probe") {
    check(profile.engine === "llama", "Basalt live capacity is not verified by this pilot");
    check(gpu.capability === "12.0", "Profile requires a discrete Blackwell GPU");
    const key = keyFileContents(args["key-file"] ?? "");
    const [health, props, models, slots] = await Promise.all(
      ["/health", "/props", "/v1/models", "/slots"].map((route) =>
        readJson(profile.port, route, key),
      ),
    );
    console.log(
      JSON.stringify(
        { ...report, live: verifyLlamaMetadata(profile, { health, props, models, slots }) },
        null,
        2,
      ),
    );
    return;
  }
  if (mode === "plan") {
    // Planning only: no model/key reads, port bindings, process creation, or config modification.
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  check(blockers.length === 0, blockers.join("; "));
  const { binary, python } = args;
  const modelPath = args["model-path"] ?? "";
  const keyFile = args["key-file"] ?? "";
  check(
    binary && NodePath.isAbsolute(binary),
    "Provide the absolute path to the approved engine binary",
  );
  NodeFS.accessSync(binary, NodeFS.constants.X_OK);
  keyFileContents(keyFile);
  const engineArgs = launchArgs(profile, { modelPath, keyFile, python });
  modelFileCheck(profile, modelPath);
  if (profile.engine === "basalt") NodeFS.accessSync(python, NodeFS.constants.X_OK);
  await checkPort(profile.port);
  // Snapshot again just before spawning: this is a conservative check, not a cross-process GPU reservation.
  const last = hostTelemetry(index);
  check(last.gpu.uuid === gpu.uuid, "GPU changed during preflight");
  const lateBlockers = launchBlockers(profile, last.gpu, last.availableRAMMiB, last.computeMiB);
  check(lateBlockers.length === 0, lateBlockers.join("; "));
  const child = NodeChildProcess.spawn(binary, engineArgs, {
    env: childEnvironment(gpu),
    stdio: "inherit",
  });
  const forward = (signal) => child.kill(signal);
  const interrupt = () => forward("SIGINT");
  const terminate = () => forward("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", terminate);
  try {
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (c, signal) => resolve(c ?? (signal === "SIGINT" ? 130 : 143)));
    });
    process.exitCode = code;
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", terminate);
  }
}

if (import.meta.main) {
  // Native errors may contain paths or HTTP details; only report their public error class.
  try {
    await main();
  } catch (error) {
    console.error(
      "Blackwell pilot refused:",
      error instanceof Error && error.constructor === Error
        ? error.message
        : (error?.name ?? "unknown error"),
    );
    process.exitCode = 1;
  }
}
