// Fork privacy policy: browser tracing remains local and never installs an upload delegate.
import * as ClientTracer from "./clientTracer";
export function configureClientTracing(): Promise<void> {
  ClientTracer.setDelegate(null);
  return Promise.resolve();
}
