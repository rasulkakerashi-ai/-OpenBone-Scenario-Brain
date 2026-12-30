# Development Playbook — Batch Work, Real Progress

> **Working rule:** Optimize for verified project progress, not the number of chat turns.

This playbook is the visible, standing workflow for every Scenario Brain development cycle. Read it before planning or implementing a milestone.

## 1. Work in complete batches

- Group related tasks into one coherent implementation batch instead of stopping after every small edit.
- Inspect related code, native OpenBone capabilities, dependencies, and known failures together before changing things.
- Plan the batch once, then implement several compatible improvements in the same pass.
- Run the relevant checks as a chain: focused tests, project checks, integration tests, then artifact/visual acceptance where available.
- When a test exposes a fixable issue, fix it and rerun the affected checks before reporting.
- Avoid repetitive progress messages. Report when a meaningful batch has reached a verified checkpoint.

## 2. Parallelize safely

- Run independent read-only inspections and independent tests in parallel when doing so saves time.
- Parallelize implementation only when files and responsibilities do not conflict.
- Keep dependent operations ordered: inspect before edit, create/update before consuming outputs, build before testing, and validate before accepting.
- Never run competing writes against the same file or branch concurrently.
- If a workflow requires a human approval, permission, or local action, identify that exact gate; do not pretend it was completed.

## 3. OpenBone is the animation engine

- Scenario Brain is the scenario-understanding, planning, and orchestration layer.
- Prefer the native tools exposed by the exact installed/pinned OpenBone MCP version for character setup, rigging, bones, weights, IK, posing, animation, facial acting, lip-sync, simulation, validation, rendering, and export.
- Do not build a parallel animation engine or replace a native OpenBone operation with a hand-built imitation.
- Keep custom code focused on story meaning, beat planning, tool selection, parameter preparation, continuity reasoning, validation, and safe orchestration.
- Inspect the live tool catalog/schema for the pinned OpenBone version before relying on a capability. Do not assume a tool from a newer release exists in the installed version.

## 4. FFmpeg timing policy

- **Before the animation-quality milestone is accepted:** use OpenBone's native capabilities for animation, rendering, and export. Do not introduce FFmpeg as a workaround for unfinished animation quality.
- **After the user accepts the animation quality:** FFmpeg may be considered for long-form joining, format conversion, or post-processing where it adds real value.
- Keep the boundary explicit in code, documentation, and reports. MP4/WebM export and long-form joining are guarded by OPENBONE_QUALITY_ACCEPTED=true; GitHub Actions must read the same repository variable. Do not silently enable an external rendering or animation path before that milestone.
- If the current OpenBone version cannot perform a required operation, document the exact limitation and available native options. Do not silently substitute an external tool.

## 5. Acceptance means evidence

A feature is not complete merely because code exists or a workflow is defined. Before enabling post-quality video processing, follow [the quality acceptance checklist](QUALITY_ACCEPTANCE.md) and wait for explicit user acceptance.

For each batch, record:
- What changed (files, behavior, and relevant commit/PR).
- Which checks actually ran and their results.
- Whether the real OpenBone MCP engine was reached, and which version/tool catalog was used.
- Whether a real artifact was produced by the application (not a mock, manually drawn substitute, or generated illustration).
- Known limitations, skipped tests, approvals, and anything that still needs the user's machine.

Distinguish clearly between:
- **Implemented** — code has been written.
- **Automated-tested** — named tests passed in the reported environment.
- **OpenBone integration-tested** — the actual MCP engine ran the operation.
- **Visually accepted** — a real output was inspected and meets the target.
- **Released/merged** — the change is actually on the intended branch or merged.

Never promote one status to another without evidence. A successful CI run is evidence for that CI environment, not proof that the user's local desktop setup was tested.

## 6. Protect the project while moving quickly

- Prefer small, reviewable commits grouped by coherent milestone.
- Preserve working scenario logic and user assets; avoid broad destructive rewrites.
- Run regression checks after changes to shared orchestration paths.
- Keep generated artifacts and temporary projects out of source control unless they are intentional acceptance fixtures.
- Do not upload project artifacts to the user's Library unless the user explicitly asks.

## 7. Batch completion report

At the end of a meaningful batch, give one concise report containing:
1. **Completed:** verified changes.
2. **Evidence:** tests, CI runs, OpenBone calls, and real artifacts.
3. **Still blocked:** approvals, unavailable local access, or native-tool limitations.
4. **Next batch:** the highest-value set of related tasks.

**Default operating principle:** do several safe, related steps per cycle; verify the whole chain; then report only what the evidence supports.
