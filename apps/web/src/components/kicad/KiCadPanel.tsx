// SPDX-License-Identifier: MIT
// Original KiCad read-only inspection pilot for T3Code-Qwen.
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  MAX_PNG_BYTES, MAX_REPORT_BYTES, MAX_RECEIPT_BYTES, parseReceipt,
  snapshotState, summarize, validatePng, validateReport,
  type ArtifactKind, type Receipt, type Revision,
} from "./kiCadPreview";

type Artifact = {
  kind: ArtifactKind;
  sha: string;
  loaded: Revision;
  png?: Blob;
  report?: string | undefined;
};

async function readBounded(file: File, max: number): Promise<ArrayBuffer> {
  if (!file.size || file.size > max) throw new Error("File is empty or exceeds the preview limit.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size || bytes.byteLength > max) throw new Error("File size changed.");
  return bytes;
}

async function digest(bytes: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

export default function KiCadPanel(props: {
  readonly workspaceMutationId: string | null;
  readonly workspaceRevision: string | null;
}) {
  const current = { mutation: props.workspaceMutationId, revision: props.workspaceRevision };
  const [artifact, setArtifact] = useState<Artifact | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [imageUrl, setImageUrl] = useState<{ sha: string; url: string } | null>(null);
  const seq = useRef(0);
  useEffect(() => () => { seq.current++; }, []);
  useEffect(() => {
    if (!artifact?.png) { setImageUrl(null); return; }
    const url = URL.createObjectURL(artifact.png);
    setImageUrl({ sha: artifact.sha, url });
    return () => URL.revokeObjectURL(url);
  }, [artifact]);

  const clear = () => {
    seq.current++;
    setArtifact(null); setReceipt(null); setError(""); setBusy(false); setStale(false);
  };

  const open = async (event: ChangeEvent<HTMLInputElement>, kind: ArtifactKind) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const attempt = ++seq.current;
    setArtifact(null); setReceipt(null); setError(""); setBusy(true); setStale(false);
    const loaded = current;
    try {
      const data = await readBounded(file, kind === "png" ? MAX_PNG_BYTES : MAX_REPORT_BYTES);
      const bytes = new Uint8Array(data);
      const report = kind === "report" ? validateReport(bytes) : undefined;
      if (kind === "png") validatePng(bytes);
      const sha = await digest(data);
      if (seq.current !== attempt) return;
      setArtifact({
        kind, sha, loaded,
        ...(kind === "png" ? { png: new Blob([data], { type: "image/png" }) } : { report }),
      });
    } catch { if (seq.current === attempt) setError("Unable to read a bounded PNG or UTF-8 report."); }
    finally { if (seq.current === attempt) setBusy(false); }
  };

  const openReceipt = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !artifact) return;
    const selected = artifact;
    const attempt = ++seq.current;
    setReceipt(null); setError(""); setBusy(true);
    try {
      const next = parseReceipt(new Uint8Array(await readBounded(file, MAX_RECEIPT_BYTES)));
      if (next.artifact_kind !== selected.kind || next.artifact_sha256 !== selected.sha)
        throw new Error("Receipt does not match the selected artifact.");
      if (seq.current === attempt) setReceipt(next);
    } catch { if (seq.current === attempt) setError("Invalid receipt or mismatched artifact SHA-256."); }
    finally { if (seq.current === attempt) setBusy(false); }
  };

  const state = artifact ? snapshotState(artifact.loaded, current, stale) : "unverified";
  // Latch a changed workspace until explicit artifact reimport; returning to an old
  // revision cannot revive a prior receipt. Guarded same-component render update.
  if (state === "stale" && !stale) setStale(true);
  // The receipt never grants access or proves current native results. The explicit
  // readonly summary is user-selectable, not sent to a model or a remote service.
  const summary = artifact && receipt && state !== "stale"
    ? summarize(receipt, artifact.sha, artifact.kind, state) : "";

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4 text-sm" aria-label="KiCad inspection">
      <header>
        <h2 className="font-semibold">KiCad inspection · v0.1.0</h2>
        <p className="text-muted-foreground">Select saved artifacts you are authorized to inspect. The OS picker does not enforce project ownership. Nothing is executed, edited, or automatically sent to an agent.</p>
      </header>
      <div className="flex flex-wrap gap-2">
        <label className="flex flex-col gap-1">
          Board / schematic PNG
          <input type="file" accept=".png,image/png" disabled={busy} onChange={event => void open(event, "png")} />
        </label>
        <label className="flex flex-col gap-1">
          Native text report
          <input type="file" accept=".txt,.rpt,.json,text/plain,application/json" disabled={busy} onChange={event => void open(event, "report")} />
        </label>
        <button type="button" className="rounded border px-2 py-1" onClick={clear}>Clear</button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {busy ? <p role="status">Reading selected file…</p> : null}
      {artifact ? <>
        <p className="break-all text-xs">Artifact SHA-256: {artifact.sha}</p>
        <p role="status">{state === "stale" ? "Workspace changed; reselect a fresh artifact and receipt."
          : state === "unverified" ? "Workspace revision unavailable; imported snapshot is unverified." : "Imported snapshot; current native verification is not established."}</p>
        {artifact.kind === "png" && imageUrl?.sha === artifact.sha ? <img key={imageUrl.url} src={imageUrl.url} alt="Selected saved KiCad raster preview"
          className="h-auto max-w-full rounded border object-contain"
          onError={() => { clear(); setError("The selected raster could not be decoded."); }} />
          : artifact.kind === "report" ? <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs">{artifact.report}</pre> : null}
        <label className="flex flex-col gap-1">
          Optional matching receipt (canonical kicad-preview-v1 JSON)
          <input type="file" accept=".json,application/json" disabled={busy || state === "stale"} onChange={event => void openReceipt(event)} />
        </label>
        {summary ? <div className="flex flex-col gap-1">
          <p className="font-medium">Compact context for chat (select and copy manually)</p>
          <textarea readOnly rows={8} className="w-full rounded border p-2 text-xs" value={summary} aria-label="Imported KiCad acceptance context" />
        </div> : null}
      </> : <p className="text-muted-foreground">No artifact selected. SVG, active documents, paths and live automation are intentionally unavailable.</p>}
    </section>
  );
}