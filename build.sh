#!/usr/bin/env bash
# SPDX-License-Identifier: MIT; Ace6Rings / AI-assisted build workflow.
set -euo pipefail
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
exec bash "$repo/scripts/qwenpool-portable/bootstrap-linux.sh" "$@"
