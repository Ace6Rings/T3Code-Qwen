// Shared with the client settings form; keep schema code browser-safe.
import { TrimmedString } from "@t3tools/contracts/baseSchemas";
import { CustomModelSetting } from "@t3tools/contracts/model";
import {
  makeBinaryPathSetting,
  makeProviderSettingsSchema,
  secretSetting,
} from "@t3tools/contracts/settings";
import { SettingsSecretValue } from "@t3tools/contracts/settingsSecretValue";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const OpenCodeSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(false)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("opencode").pipe(
      Schema.annotateKey({
        title: "Command",
        description: "Program to run, as a name or a full path.",
        providerSettingsForm: {
          placeholder: "opencode",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    serverUrl: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Server URL",
        description: "Leave empty and T3 Code starts one.",
        providerSettingsForm: {
          placeholder: "http://127.0.0.1:4096",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    serverPassword: SettingsSecretValue.pipe(
      secretSetting,
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Server password",
        description: "Only if that server asks for one.",
        providerSettingsForm: {
          control: "password",
          placeholder: "Optional",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    deferredProxyModel: Schema.optionalKey(TrimmedString).pipe(
      Schema.annotateKey({
        title: "Deferred T3 tools for model",
        description: "Optional exact provider/model slug for local OpenCode 2.7+ workers. T3 tools remain accessible through tool search and call. Blank keeps eager tools.",
        providerSettingsForm: { placeholder: "poly-local/qwen4", clearWhenEmpty: "omit" },
      }),
    ),
    deterministicTitleModel: Schema.optionalKey(TrimmedString).pipe(
      Schema.annotateKey({
        title: "Deterministic title for model",
        description: "Optional exact provider/model slug. New local OpenCode 2.7+ sessions use the thread title without a separate model title request.",
        providerSettingsForm: { placeholder: "poly-local/qwen4", clearWhenEmpty: "omit" },
      }),
    ),
    generationMetricsModel: Schema.optionalKey(TrimmedString).pipe(
      Schema.annotateKey({
        title: "Generation metrics model",
        description: "Optional exact local provider/model slug. Requires the matching OpenCode native timing plugin; no timing is estimated when missing.",
        providerSettingsForm: { placeholder: "poly-local/qwen4", clearWhenEmpty: "omit" },
      }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["binaryPath", "serverUrl", "serverPassword", "deferredProxyModel", "deterministicTitleModel", "generationMetricsModel"],
  },
);
export type OpenCodeSettings = typeof OpenCodeSettings.Type;
