/** Preserve default native title generation except an explicitly configured local model. */
export function localWorkerTitle(input: {
  readonly configuredModel?: string | undefined;
  readonly selectedModel: string;
  readonly external: boolean;
  readonly supported: boolean;
  readonly seedTitle?: string | undefined;
}): string | undefined {
  const model = input.configuredModel?.trim();
  if (
    input.external ||
    !input.supported ||
    !model ||
    !/^[^/\s*]+\/[^\s*]+$/u.test(model) ||
    model !== input.selectedModel
  ) {
    return undefined;
  }
  return input.seedTitle?.trim() || "Local worker";
}
