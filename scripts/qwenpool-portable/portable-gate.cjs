// SPDX-License-Identifier: MIT; Ace6Rings, AI-assisted portable package entry.
'use strict';
try { require('./portable-gate.logic.cjs').validateNative(); }
catch { process.stderr.write('QwenPool portable candidate refused: use the verified private-profile launcher.\n'); process.exit(78); }
// No compileCache or T3 main loading before the mandatory package gate.
require('./apps/desktop/dist-electron/boot.cjs');