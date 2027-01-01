import { useGT } from "gt-react";
import { SettingsSection } from "./settingsLayout";
export function TelemetryExportSettings() {
  const gt = useGT();
  return <SettingsSection title={gt`OpenTelemetry export`} id="telemetry-export">
    <p className="px-4 py-4 text-sm text-muted-foreground">{gt`Remote telemetry is not provided in this fork. Local diagnostic records remain available.`}</p>
  </SettingsSection>;
}
