// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
// Proposed typed preload boundary. Not installed/registered.
// Only in the trusted bundled app preload, never fixture iframe or guest.
export interface LocalLeafPacket {
  readonly version: 1;
  readonly taskId: string;
  readonly base: string;
  readonly scope: string;
  readonly goal: string;
  readonly contract: string;
  readonly deliver: string;
  readonly acceptance: string;
  readonly stop: string;
  readonly contextTokens: number;
  readonly maxOutputTokens: number;
  readonly inputEstimate: number;
}
export type LocalCandidate = {
  readonly taskId: string;
  readonly base: string;
  readonly requestedModel: "qwenpool/swift-iq3";
  readonly status: "candidate" | "incomplete";
  readonly content: string;
  readonly finishReason: "stop" | "length";
  readonly measuredInputUnits: number;
  readonly declaredInputEstimate: number;
  readonly usage: { readonly promptTokens: number; readonly completionTokens: number; readonly totalTokens: number };
  readonly receipt: null;
  readonly receiptStatus: "private_to_coordinator_not_exposed";
  readonly requiresIndependentAcceptance: true;
  readonly retry: false;
};
export type LocalFailure = {
  readonly status: "error";
  readonly code: string;
  readonly admissionUnknown: boolean;
  readonly retry: false;
};
export interface LocalLeafCaller {
  // Only explicit user-driven review; never a model-visible provider tool.
  submit(packet: LocalLeafPacket): Promise<LocalCandidate | LocalFailure>;
}

