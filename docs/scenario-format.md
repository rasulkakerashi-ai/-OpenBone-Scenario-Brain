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
- Default action duration: 2 seconds.
- Default dialogue duration: 3 seconds.
- Dialogue belongs to the named character. There is no implicit narrator.
- Unknown directives, malformed lines, duplicate IDs and undeclared character IDs are errors, not silently discarded text.
- A scene with no beats is rejected.

## Output

The compiler emits a versioned JSON plan. Each beat includes its scene-local `localStart` and global `start` / `end` times, duration, character ID, role, content and kind (`action` or `dialogue`). Scenes are placed sequentially on one continuous timeline. The plan is an intermediate representation, not an OpenBone project or rendered video.
