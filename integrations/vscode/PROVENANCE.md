# VS Code bridge provenance (private review candidate)

The 14 v0.1.5 bridge source and test files were imported byte-for-byte from the independently reviewed source-only archive (SHA-256 AEB28A26C6CC6560687E602BDC2826F194EEB93461C4DB567B83C8D9CD4206FE). The earlier v0.1.4 candidate is superseded: native VS Code exposed an invalid contributed view container identifier. v0.1.5 passed 63/63 source checks and independent isolated Windows GUI qualification (status-bar entry, actual right secondary sidebar, no-workspace guidance and disabled send; built-in Chat preserved). No real provider, user project or credentials were accessed during GUI qualification.

Scoped earlier local versions 0.1.0, 0.1.1 and 0.1.3 use publisher ace6rings-local and no external runtime package dependencies. Source uses local bridge modules, Node built-ins and the VS Code extension API. No prior bridge LICENSE or NOTICE was found; repository root MIT license and upstream attribution remain unchanged. This note makes no additional copyright claim. Confirm owner licensing intent before public redistribution.

The local .gitattributes preserves original reviewed source bytes when Git would otherwise normalize line endings. No VSIX, installed state, credentials or generated binary is included.
