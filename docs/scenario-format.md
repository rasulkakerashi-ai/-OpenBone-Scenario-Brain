# Scenario text format (v1)

The first parser is intentionally strict. It converts clearly marked lines into a reliable plan; it does not pretend to understand arbitrary prose yet.

Labels may be written in English or Persian. Each field is separated by a vertical bar (`|`).

## Directives

```text
Title: The Lost Key
Character: sara | Sara | curious child
Character: ali | Ali | careful friend

Scene: Outside the old house
Action: sara | looks under the wooden steps | 2.0
Dialogue: sara | I think I saw it here. | 3.0
Action: ali | kneels and points to a small key | 2.5
Dialogue: ali | There it is, beside the stone! | 3.0

# Timed overlap example
# The fourth field is the scene-local start time in seconds.
# Sara walks while Ali begins speaking at second 1.
Action: sara | walks toward Ali | 4 | 0
Dialogue: ali | Wait for me! | 2 | 1

# Group dialogue: the optional fifth field explicitly names the audience.
# Only these declared characters receive an automatic listener reaction.
Dialogue: sara | No, I disagree. | 2 | 0 | to=ali,reza
```

Persian labels are also accepted:

```text
عنوان: کلید گمشده
شخصیت: sara | سارا | کودک کنجکاو
شخصیت: ali | علی | دوست محتاط

صحنه: جلوی خانه قدیمی
کنش: sara | زیر پله‌های چوبی را نگاه می‌کند | 2
گفتگو: sara | فکر کنم همین‌جا دیدمش. | 3
کنش: ali | زانو می‌زند و به کلید اشاره می‌کند | 2.5
گفتگو: ali | آنجاست، کنار سنگ! | 3
```

## Rules

- Declare each character before using their ID in an action or dialogue.
- Character IDs use letters, numbers, underscores or hyphens.
- A scene starts with `Scene:` / `صحنه:`. If omitted, one default scene is created.
- An action or dialogue duration is optional and is measured in seconds.
- A fourth optional field sets an explicit scene-local start time in seconds: `character_id | content | duration | start_time`.
- A fifth optional field on dialogue only sets an explicit audience: `to=character_id` or `to=character_id,other_id`. Every recipient must be declared and must differ from the speaker. The stage planner uses these audience links to aim each character toward their most relevant dialogue partner; in group conversations, each listener looks toward the speaker, while the speaker focuses on the most frequently addressed (or nearest tied) recipient.
- Explicit start times may overlap, allowing actions and dialogue to be planned concurrently. A later beat without an explicit start time begins after the furthest scheduled end so far.
- Default action duration: 2 seconds.
- Default dialogue duration: 3 seconds.
- Dialogue belongs to the named character. There is no implicit narrator. Automatic dialogue reactions are added only for recipients who are otherwise unoccupied and also have dialogue in the scene. In a two-character scene the other character remains the backward-compatible default audience; in a cast of three or more, the audience must be explicit with the fifth `to=` field, so the planner never guesses who is being addressed: surprise cues (for example “Really?” / «واقعاً؟») produce a native surprise gesture, clear agreement cues (for example “Yes” / «بله») produce a nod, clear disagreement cues (for example “No” / «نه») produce a head shake, and other lines produce attentive listening. Set `autoDialogueReactions: false` in planner options to disable this behavior.
- Unknown directives, malformed lines, duplicate IDs and undeclared character IDs are errors, not silently discarded text.
- A scene with no beats is rejected.

## Output

The compiler emits a versioned JSON plan (v2). Each beat includes its scene-local `localStart` and global `start` / `end` times, duration, character ID, role, content and kind (`action` or `dialogue`). Scenes are placed sequentially on one continuous timeline; beats inside a scene may overlap when explicit start times are supplied. Each compiled scene contains independent per-character `tracks`, with beats sorted by start time. The plan flags overlap with `hasOverlaps`. Cross-character overlaps execute in native OpenBone state-machine layers, one per character, with timed hold states preserving offsets on the shared timeline. Overlapping beats on the same character remain unsupported and are rejected rather than flattened. The long-form segment renderer also remains sequential-only. The plan is an intermediate representation, not an OpenBone project or rendered video.
