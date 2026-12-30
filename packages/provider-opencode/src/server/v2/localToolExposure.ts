/** Per-instance explicit opt-in; exact model identity and no external credentials. */
export function resolveLocalToolExposure(input: {
  readonly configuredModel?: string | undefined;
  readonly selectedModel: string;
  readonly external: boolean;
  readonly supported: boolean;
}): "deferred-proxy" | undefined {
  const model = input.configuredModel?.trim();
  return !input.external &&
    input.supported &&
    model &&
    /^[^/\s*]+\/[^\s*]+$/u.test(model) &&
    model === input.selectedModel
    ? "deferred-proxy"
    : undefined;
}
