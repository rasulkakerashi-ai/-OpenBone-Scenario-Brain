# Automatic dialogue listener reactions

For a scene with exactly two declared characters, the planner can automatically add a simultaneous `listens attentively` beat for the other character while a character speaks.

The generated beat:
- Uses the same start time and duration as the speaker's dialogue.
- Is added only when the listener already has another beat in that scene.
- Is skipped if the listener already has an overlapping action or dialogue.
- Is matched to an existing native `listen` clip when available, or to Scenario Brain's conservative procedural listening gesture when the rig supports it.
- Is marked with `generated: true` and `reactionForBeatId` so it can be traced to the spoken line.

This creates concurrent character tracks, so execution requires separate rig projects for both characters. For casts larger than two, listener selection is deliberately left explicit rather than guessed. Set `autoDialogueReactions: false` in `compileScenario` to disable the behavior.
\nLong-form `segment` and `render-segments` CLI workflows currently disable automatic listener reactions because the segmented renderer does not yet support multi-layer timelines. Normal plan, prepare and build workflows keep them enabled.\n