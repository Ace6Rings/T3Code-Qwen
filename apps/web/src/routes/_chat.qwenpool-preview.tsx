// QwenPool offline synthetic preview; no provider, credentials, or live transport.
import { createFileRoute } from "@tanstack/react-router";
import fixture from "../components/qwenpool-preview/workbench.fixture.html?raw";

export const Route = createFileRoute("/_chat/qwenpool-preview")({
  component: QwenPoolPreview,
});

function QwenPoolPreview() {
  return (
    <section className="flex h-dvh min-h-0 w-full flex-col overflow-hidden" aria-label="QwenPool offline preview">
      <div className="shrink-0 border-b px-3 py-2 text-xs" role="status">
        QwenPool fixture preview · no live hosts, model calls, credentials, or network.
      </div>
      <iframe className="min-h-0 w-full flex-1 border-0" title="QwenPool synthetic workbench" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={fixture} />
    </section>
  );
}