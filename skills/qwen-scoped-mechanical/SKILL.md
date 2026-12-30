---
name: qwen-scoped-mechanical
description: Use only for bounded code maintenance with explicit acceptance criteria; skip trivial or unrelated tasks.
---
Read relevant source once; reuse context. Identify allowed files, exact behavior, boundaries, invariants. Make minimal edits; preserve unrelated interfaces; no dependencies. Check normal, missing, zero, invalid and boundary cases, exact outputs/types/formatting where relevant. Test when permitted; inspect diff. One targeted repair, then recheck; report remaining failures. Summarize files, verified checks, unknowns in three bullets max. No tool narration.
