# Portable local-worker pilots (optional source only)

Four independent dependency-free Node 24 TypeScript components, not imported by the application or activated automatically:

- context: exact resident logical-context planning and rendering gate.
- scope: task-bound restrictive worker scope and diagnostic permission probe, preserving prior allow only for exact owner-authorized reads.
- patch-v2: deterministic in-memory exact compact patch compilation (one to four files, bounded aggregate size).
- gates: frozen baseline/candidate gate recipes and compact receipt validation.

From this folder run `node --test context/contextPolicy.test.ts scope/workerScope.test.ts patch-v2/compactPatch.test.ts gates/gateRecipes.test.ts`. Node 24 native type stripping was used; combined 64/64 unit tests and independent reviews passed. See each README for exact trust boundaries and SHA256_MANIFEST.json for reviewed source bytes. No package install, network or paid provider needed.

The patch-v2 compiler was manually exercised on a real bounded local-worker parser task: it rejected invalid line-mode delivery before mutation, accepted an exact alternate substring patch, and independent syntax and project checks subsequently passed. This is a single scoped canary, not proof of universal accuracy or speed.

No application typecheck/build, real sandboxed runner, native permission attestation, durable replay ledger, actual tokenizer and renderer binding, dispatch, host telemetry, or automatic file application is provided. Those integrations require separately verified authorization, exact file identity, CAS/lease/revoke checks, resource and price gates, trusted runner, and independent functional acceptance. Do not import these modules into regular sessions or enable live routing solely from these tests. This portable source-only suite changes no installed T3 runtime.
