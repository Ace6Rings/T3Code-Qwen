// SPDX-License-Identifier: MIT
// Original KiCad read-only inspection pilot for T3Code-Qwen.
export const MAX_PNG_BYTES = 8 * 1024 * 1024;
export const MAX_REPORT_BYTES = 128 * 1024;
export const MAX_RECEIPT_BYTES = 4096;
export type ArtifactKind = "png" | "report";
type Check = "drc" | "erc";
type NativeCheck = Readonly<{ kind: Check; errors: number; warnings: number; excluded: number | null; unconnected: number | null; parity: number | null }>;
export type Receipt = Readonly<{
  version: "kicad-preview-v1";
  scope: string;
  snapshot_sha256: string;
  artifact_sha256: string;
  artifact_kind: ArtifactKind;
  native_version: string;
  checks: readonly NativeCheck[];
  advisory_count: number;
}>;
const sha = /^[a-f0-9]{64}$/;
function fail(): never { throw new Error("Invalid or unsupported KiCad artifact or receipt."); }
function exact(v: unknown, keys: readonly string[]): Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return fail();
  const r = v as Record<string, unknown>;
  if (Object.keys(r).length !== keys.length || keys.some(k => !Object.hasOwn(r, k))) return fail();
  return r;
}
function hash(v: unknown): string {
  return typeof v === "string" && sha.test(v) ? v : fail();
}
function integer(v: unknown): number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000 ? v : fail();
}
function text(bytes: Uint8Array, max: number): string {
  if (!bytes.length || bytes.length > max) return fail();
  const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s)) return fail();
  return s;
}
// The receipt is intentionally canonical compact JSON, not an arbitrary native report.
// Exact re-encoding rejects duplicated keys, noncanonical encodings and trailing material.
export function parseReceipt(bytes: Uint8Array): Receipt {
  const raw = text(bytes, MAX_RECEIPT_BYTES);
  const value: unknown = JSON.parse(raw);
  if (JSON.stringify(value) !== raw) return fail();
  const r = exact(value, ["version", "scope", "snapshot_sha256", "artifact_sha256", "artifact_kind", "native_version", "checks", "advisory_count"]);
  if (r.version !== "kicad-preview-v1" ||
      typeof r.scope !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(r.scope) ||
      (r.artifact_kind !== "png" && r.artifact_kind !== "report") ||
      typeof r.native_version !== "string" || !/^(?:9|10)\.0\.\d{1,3}$/.test(r.native_version) ||
      !Array.isArray(r.checks) || r.checks.length < 1 || r.checks.length > 2) return fail();
  const seen = new Set<string>();
  const checks = r.checks.map((v: unknown): NativeCheck => {
    const c = exact(v, ["kind", "errors", "warnings", "excluded", "unconnected", "parity"]);
    if ((c.kind !== "drc" && c.kind !== "erc") || seen.has(c.kind) ||
        (c.kind === "erc" && (c.unconnected !== null || c.parity !== null))) return fail();
    seen.add(c.kind);
    return Object.freeze({ kind: c.kind, errors: integer(c.errors), warnings: integer(c.warnings),
      excluded: c.excluded === null ? null : integer(c.excluded), unconnected: c.unconnected === null ? null : integer(c.unconnected), parity: c.parity === null ? null : integer(c.parity) });
  });
  return Object.freeze({ version: r.version, scope: r.scope, snapshot_sha256: hash(r.snapshot_sha256),
    artifact_sha256: hash(r.artifact_sha256), artifact_kind: r.artifact_kind, native_version: r.native_version,
    checks: Object.freeze(checks), advisory_count: integer(r.advisory_count) });
}
export function validateReport(bytes: Uint8Array): string { return text(bytes, MAX_REPORT_BYTES); }
// Only native raster PNG is accepted. This bounds decoding memory, rejects SVG/HTML,
// and does not imply cryptographic provenance or validation of PNG compressed data.
export function validatePng(bytes: Uint8Array): Readonly<{width: number; height: number}> {
  if (bytes.length < 45 || bytes.length > MAX_PNG_BYTES ||
      ![137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((v,i) => bytes[i] === v)) return fail();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height || width > 4096 || height > 4096 || width * height > 8_000_000) return fail();
  // Require a complete bounded chunk stream, one IHDR, at least one IDAT, and final IEND;
  // no animated PNG or text/profile payloads. Actual decode remains the browser's image decoder.
  let offset = 8, count = 0, idat = false;
  const allowed = new Set(["IHDR","PLTE","IDAT","IEND","tRNS","pHYs","gAMA","cHRM","sRGB"]);
  while (offset + 12 <= bytes.length && count++ < 1024) {
    const len = view.getUint32(offset);
    if (len > bytes.length - offset - 12) return fail();
    const kind = String.fromCharCode(...bytes.subarray(offset+4,offset+8));
    if (!allowed.has(kind) || (kind === "IHDR" && (offset !== 8 || len !== 13))) return fail();
    if (kind === "IDAT") idat = true;
    offset += len + 12;
    if (kind === "IEND") {
      if (len !== 0 || !idat || offset !== bytes.length) return fail();
      return Object.freeze({width,height});
    }
  }
  return fail();
}
export type Revision = Readonly<{ mutation: string | null; revision: string | null }>;
export function snapshotState(loaded: Revision, current: Revision, previouslyStale = false): "stale" | "unverified" | "unchanged" {
  if (previouslyStale || loaded.mutation !== current.mutation || loaded.revision !== current.revision) return "stale";
  return loaded.mutation === null || loaded.revision === null ? "unverified" : "unchanged";
}
export function summarize(receipt: Receipt, artifactSha: string, kind: ArtifactKind, state: ReturnType<typeof snapshotState>): string {
  if (receipt.artifact_kind !== kind || receipt.artifact_sha256 !== artifactSha || state === "stale") return fail();
  const rows = receipt.checks.map(c => `${c.kind.toUpperCase()}: errors=${c.errors}; warnings=${c.warnings}; excluded=${c.excluded === null ? "unknown" : c.excluded}; unconnected=${c.unconnected === null ? "unknown" : c.unconnected}; parity=${c.parity === null ? "unknown" : c.parity}`);
  return [
    "KiCad inspection context (imported, unauthenticated; not an acceptance decision)",
    `Scope alias: ${receipt.scope}; native version claimed: ${receipt.native_version}`,
    `Claimed snapshot SHA256: ${receipt.snapshot_sha256}`,
    `Selected artifact SHA256: ${artifactSha}`,
    ...rows,
    `Advisory findings count: ${receipt.advisory_count}; workspace freshness: ${state}`,
    "Independently verify exact current manifest, native full checks and design intent before accepting. No electrical/fabrication claim.",
  ].join("\n");
}