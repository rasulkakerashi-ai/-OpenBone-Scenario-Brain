# Matching scenario beats to a character rig

The `prepare` command compares scenario beats with animation clips already present in an OpenBone project. It does not invent bones, animations or character assets.

```bash
node src/cli.js prepare examples/short-scene.txt --project path/to/character.obone
```

For actions that cannot be inferred from their wording, provide a JSON mapping file:

```json
{
  "looks beneath the wooden steps": "search",
  "Dialogue": "talk"
}
```

Mapping keys are checked in this order: beat ID, exact beat content, then beat kind. Values must name an animation clip that exists in the inspected project.

## Matching policy

- Dialogue must match an actual talking/speaking clip. It is never silently replaced by idle.
- Recognised action words (walk, run, jump, wave, sit, stand, turn, look, kneel, point, pick, fall, dance) can match corresponding clip names.
- Persian action phrases are supported for common motions.
- Unmatched beats are reported and block execution.
- The current executor readiness check requires one character per rig. Multi-character scene composition needs a separate orchestration milestone and is not falsely marked ready.

The command writes a preparation report and makes no OpenBone edits.
