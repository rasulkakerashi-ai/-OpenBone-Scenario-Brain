# Native dialogue lip-sync

Scenario Brain can ask OpenBone to generate mouth keys from an existing WAV voice recording. It does not synthesize a voice: provide the dialogue audio yourself.

The builder accepts three optional maps:

- `dialogueAudio`: beat ID → WAV path. Paths may be absolute or relative to the OpenBone project file.
- `mouthSlots`: character ID → the character's mouth slot.
- `mouthMappings`: character ID → optional mapping for all six shapes: `rest`, `closed`, `small`, `open`, `wide`, and `round`.

Example:

```js
await buildSequenceOnProject(projectPath, plan, {
  dialogueAudio: {
    "scene-1-beat-2": "audio/sara-line.wav"
  },
  mouthSlots: {
    sara: "Mouth"
  },
  mouthMappings: {
    sara: {
      rest: "mouth_rest",
      closed: "mouth_closed",
      small: "mouth_small",
      open: "mouth_open",
      wide: "mouth_wide",
      round: "mouth_round"
    }
  },
  exportFormat: "mp4"
});
```

Only dialogue beats with a matched per-beat occurrence animation are eligible. The builder imports the WAV with OpenBone's `import_audio`, then calls its native `lip_sync` tool. The mapping must match attachment names in that character's mouth slot. Reusable source animations are not modified. When lip-sync succeeds, video export includes the dialogue audio; GIF previews remain silent.

If no WAV, mouth slot, occurrence animation, or native MCP tool is available, the lip-sync pass is skipped rather than guessed.
