import type { DesktopServerExposureMode } from "@t3tools/contracts/ipc";
import * as NetService from "@t3tools/shared/Net";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export const DEFAULT_DESKTOP_BACKEND_PORT = 3773;
const MAX_TCP_PORT = 65_535;
const DESKTOP_BACKEND_PORT_PROBE_HOSTS = ["127.0.0.1", "0.0.0.0", "::"] as const;
const WINDOWS_LOCAL_PROBE_HOSTS = ["127.0.0.1"] as const;

// A Windows bind probe is a real temporary listener; do not probe network interfaces
// for a backend that is going to listen only on IPv4 loopback. Preserve the existing
// broader conflict checks for network-enabled and WSL primary backends.
export function desktopBackendPortProbeHosts(input: {
  readonly platform: NodeJS.Platform;
  readonly mode: DesktopServerExposureMode;
  readonly wslOwnsHome: boolean;
  readonly portable: boolean;
}): readonly string[] {
  return input.platform === "win32" &&
    !input.wslOwnsHome &&
    (input.portable || input.mode === "local-only")
    ? WINDOWS_LOCAL_PROBE_HOSTS
    : DESKTOP_BACKEND_PORT_PROBE_HOSTS;
}

export class DesktopBackendPortUnavailableError extends Schema.TaggedError<DesktopBackendPortUnavailableError>()(
  "DesktopBackendPortUnavailableError",
  {
    startPort: Schema.Int,
    maxPort: Schema.Int,
    hosts: Schema.Array(Schema.String),
  },
) {
  override get message(): string {
    return `No desktop backend port is available on hosts ${this.hosts.join(", ")} between ${this.startPort} and ${this.maxPort}.`;
  }
}

export const resolveDesktopBackendPort = Effect.fn("resolveDesktopBackendPort")(function* (
  configuredPort: Option.Option<number>,
  hosts: readonly string[],
) {
  if (Option.isSome(configuredPort)) {
    return {
      port: configuredPort.value,
      selectedByScan: false,
    } as const;
  }

  const net = yield* NetService.NetService;
  for (let port = DEFAULT_DESKTOP_BACKEND_PORT; port <= MAX_TCP_PORT; port += 1) {
    let availableOnEveryHost = true;

    for (const host of hosts) {
      if (!(yield* net.canListenOnHost(port, host))) {
        availableOnEveryHost = false;
        break;
      }
    }

    if (availableOnEveryHost) {
      return {
        port,
        selectedByScan: true,
      } as const;
    }
  }

  return yield* new DesktopBackendPortUnavailableError({
    startPort: DEFAULT_DESKTOP_BACKEND_PORT,
    maxPort: MAX_TCP_PORT,
    hosts,
  });
});
