# Procedural Character Creator

Scenario Brain can now ask the native OpenBone MCP server to create an editable cartoon humanoid from native vector shapes. It does not create a parallel animation format or renderer.

## Create a character

```bash
node src/cli.js character create --name "Story Hero" --out characters/story-hero.obone
```

The first built-in template creates separate bones and slots for the torso, neck, head, upper arms, forearms, hands, thighs, shins and feet. Face details are separate vector attachments. The `Mouth` slot includes `mouth_rest`, `mouth_closed`, `mouth_small`, `mouth_open`, `mouth_wide` and `mouth_round` attachments, with a jaw bone for generated speaking gestures. This makes the starter rig compatible with the project's six-shape dialogue/lip-sync mapping. It creates seven editable native clips (`Idle`, `Walk`, `Run`, `Talk`, `Wave`, `Jump`, `Point`), validates the project and exports a PNG preview. The face and outfit now include ears, brows, eye highlights, collar, pocket, belt and buckle details, all as separate recolourable vector attachments.

Optional palette flags:
- `--skin #e8aa78`
- `--hair #493329`
- `--shirt #3978a8`
- `--trousers #34445e`
- `--shoes #292a32`
- `--accent #e6b84d`
- `--background #f4f1e8`

This is a more detailed flat-vector starter character, not yet a high-detail illustrated character. The design is modular so a later art-generation stage can replace individual vector parts while preserving the rig and animation names. The current template has front-facing art only; side/back views, outfit variants, facial-expression sets, and a visual editor are follow-up phases.

The implementation uses only native OpenBone operations: `new_project`, `add_bone`, `add_slot`, `add_shape`, `create_animation`, `set_keys`, `validate`, and `export_file`.
