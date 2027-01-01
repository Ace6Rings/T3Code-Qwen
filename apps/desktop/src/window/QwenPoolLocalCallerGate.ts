// SPDX-License-Identifier: MIT; Ace6Rings, AI-assisted local caller opt-in.
export const NATIVE_MOCK_QUALIFICATION_SHA = "b4e935f2304384815758d255da9365721221613591305cfe7b577d433cf08954";
export function isNativeLocalCallerOptedIn(input: {
  readonly portable: boolean; readonly packaged: boolean; readonly platform: string;
  readonly optIn: string | undefined; readonly qualificationSha: string | undefined;
}): boolean {
  return input.portable === true && input.packaged === true && input.platform === "win32" &&
    input.optIn === "1" && input.qualificationSha === NATIVE_MOCK_QUALIFICATION_SHA;
}