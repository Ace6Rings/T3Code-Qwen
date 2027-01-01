import type { ClientErrorSource } from "@t3tools/contracts/server";
import { extractAppStackFrames, scrubErrorTag } from "@t3tools/shared/telemetryScrub";

export function describeClientError(error: unknown) {
  if (error === null || error === undefined) return undefined;
  return {
    errorTag: scrubErrorTag(error instanceof Error ? error.name : typeof error),
    appFrames: extractAppStackFrames(error),
  };
}

// No automatic client crash collection or reports. Explicit local error display remains.
export function reportClientError(_source: ClientErrorSource, _error: unknown): void {}
export function startClientErrorReporting(): void {}
