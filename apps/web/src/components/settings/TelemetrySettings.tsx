import { useGT } from "gt-react";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
export function useTelemetryLockedOffMessage(): string {
  return useGT()`Automatic telemetry is disabled in this privacy build.`;
}
export function TelemetrySettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  return <SettingsRow {...setting("telemetry")}
    description={gt`Automatic data collection and remote telemetry are disabled in this fork. Local diagnostics and your explicitly requested provider connections remain available.`}
    control={<span className="text-sm text-muted-foreground" aria-label={gt`Telemetry off`}>{gt`Off`}</span>} />;
}
