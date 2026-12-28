const ACTION_RULES = [
  { keys: ["approach", "approaches", "approaching", "come closer", "moves closer", "walk toward", "walks toward", "نزدیک می‌شود", "نزدیک میشه", "به او نزدیک"], clips: ["approach"], exclusive: true },
  { keys: ["retreat", "retreats", "retreating", "backs away", "back away", "moves away", "عقب‌نشینی", "عقب نشینی", "عقب می‌رود", "عقب میره"], clips: ["retreat"], exclusive: true },
  { keys: ["walk", "walking", "walks", "راه می‌رود", "راه میره", "قدم می‌زند"], clips: ["walk"] },
  { keys: ["run", "running", "runs", "می‌دود", "دویدن"], clips: ["run"] },
  { keys: ["jump", "jumping", "jumps", "jump up", "leaps", "می‌پرد", "پرش", "می‌جهد"], clips: ["jump"] },
  { keys: ["attack", "attacks", "attacking", "strike", "strikes", "hits", "hit", "حمله می‌کند", "حمله میکند", "ضربه می‌زند", "ضربه میزند"], clips: ["attack"] },
  { keys: ["hurt", "gets hurt", "is injured", "injured", "آسیب می‌بیند", "آسیب میبیند", "زخمی می‌شود", "زخمی میشود"], clips: ["hurt"] },
  { keys: ["die", "dies", "dying", "is killed", "میمیرد", "می‌میرد", "جان می‌دهد", "جان میدهد"], clips: ["die"] },
  { keys: ["wave", "waving", "waves", "دست تکان", "سلام می‌کند"], clips: ["wave"] },
  { keys: ["sit", "sits", "sitting", "می‌نشیند"], clips: ["sit"] },
  { keys: ["stand", "stands", "standing", "می‌ایستد"], clips: ["stand", "idle"] },
  { keys: ["turn", "turns", "turning", "می‌چرخد"], clips: ["turn"] },
  { keys: ["surprise", "surprised", "gasps", "startled", "متعجب", "تعجب می‌کند", "تعجب میکند", "وحشت‌زده", "جا می‌خورد", "جا میخورد"], clips: ["surprise"] },
  { keys: ["look", "looks", "looking", "نگاه می‌کند"], clips: ["look", "search"] },
  { keys: ["kneel", "kneels", "kneeling", "زانو می‌زند"], clips: ["kneel"] },
  { keys: ["point", "points", "pointing", "اشاره می‌کند"], clips: ["point"] },
  { keys: ["nod", "nods", "nodding", "nods head", "سر تکان می‌دهد", "سر تکان میدهد", "تأیید می‌کند"], clips: ["nod"] },
  { keys: ["listen", "listens", "listening", "گوش می‌دهد", "گوش میدهد", "با دقت گوش"], clips: ["listen"] },
  { keys: ["offer", "offers", "offering", "hand over", "hands over", "give", "gives", "تعارف می‌کند", "تعارف میکند", "به او می‌دهد", "به او میدهد"], clips: ["offer"] },
  { keys: ["receive", "receives", "receiving", "accepts", "takes", "take", "دریافت می‌کند", "دریافت میکند", "از او می‌گیرد", "از او میگیرد"], clips: ["receive"] },
  { keys: ["offer", "offers", "offering", "hand over", "hands over", "gives", "give", "تعارف می‌کند", "تعارف میکند", "می‌دهد", "میدهد", "به او می‌دهد", "به او میدهد"], clips: ["offer"] },
  { keys: ["receive", "receives", "receiving", "accepts", "takes", "take", "می‌گیرد", "میگیرد", "دریافت می‌کند", "دریافت میکند", "از او می‌گیرد", "از او میگیرد"], clips: ["receive"] },
  { keys: ["pick", "picks", "pick up", "برمی‌دارد"], clips: ["pick", "grab"] },
  { keys: ["fall", "falls", "falling", "falls down", "collapses", "می‌افتد", "زمین می‌خورد", "زمین میخورد"], clips: ["fall"] },
  { keys: ["idle", "waits", "stands still", "منتظر می‌ماند", "منتظر میماند", "بی‌حرکت می‌ایستد"], clips: ["idle"] },
  { keys: ["dance", "dances", "dancing", "می‌رقصد"], clips: ["dance"] }
];

function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u064A]/gu, "ی")
    .replace(/[\u0643]/gu, "ک")
    .replace(/[\u0640]/gu, "")
    .replace(/[_-]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function findClip(name, animations) {
  const wanted = normalize(name);
  return animations.find(animation => normalize(animation.name) === wanted)
    ?? animations.find(animation => normalize(animation.name).includes(wanted));
}

function effectiveDuration(animation) {
  if (Number.isFinite(animation.duration) && animation.duration > 0) return animation.duration;
  let lastKey = 0;
  for (const timeline of animation.timelines ?? []) {
    for (const key of timeline.keys ?? []) lastKey = Math.max(lastKey, Number(key.time) || 0);
  }
  return lastKey;
}

function inferClip(beat, animations) {
  if (beat.kind === "dialogue") {
    for (const clipName of ["talk", "speak", "dialogue", "speech"]) {
      const clip = findClip(clipName, animations);
      if (clip) return { clip, reason: `dialogue beat matched speaking clip: ${clipName}` };
    }
    return null;
  }

  const content = normalize(beat.content);
  for (const rule of ACTION_RULES) {
    if (rule.keys.some(key => content.includes(normalize(key)))) {
      for (const clipName of rule.clips) {
        const clip = findClip(clipName, animations);
        if (clip) return { clip, reason: `matched action keyword: ${clipName}` };
      }
      if (rule.exclusive) return null;
    }
  }

  const words = content.split(/\s+/u).filter(word => word.length >= 4);
  const candidate = animations.find(animation => {
    const clipWords = normalize(animation.name).split(/\s+/u);
    return words.some(word => clipWords.includes(word));
  });
  return candidate ? { clip: candidate, reason: "matched a shared action word" } : null;
}

export function matchPlanToAnimations(plan, animations, customMap = {}) {
  if (!Array.isArray(animations)) throw new Error("OpenBone animations must be an array.");
  const matches = [];
  const unmatched = [];

  for (const scene of plan.scenes) {
    for (const beat of scene.beats) {
      const explicit = customMap[beat.id] ?? customMap[beat.content] ?? customMap[beat.kind];
      let result = null;
      if (typeof explicit === "string") {
        const clip = findClip(explicit, animations);
        if (clip) result = { clip, reason: "explicit mapping" };
        else unmatched.push({ beatId: beat.id, character: beat.characterName, content: beat.content, reason: `mapped clip "${explicit}" does not exist in this project` });
      } else {
        result = inferClip(beat, animations);
      }

      if (result) {
        matches.push({
          beatId: beat.id,
          characterId: beat.characterId,
          characterName: beat.characterName,
          kind: beat.kind,
          content: beat.content,
          animationId: result.clip.id,
          animationName: result.clip.name,
          animationDuration: effectiveDuration(result.clip),
          reason: result.reason
        });
      } else if (!unmatched.some(item => item.beatId === beat.id)) {
        unmatched.push({
          beatId: beat.id,
          character: beat.characterName,
          content: beat.content,
          reason: beat.kind === "dialogue"
            ? "no speaking/talking animation found; dialogue is not replaced with idle"
            : "no matching animation clip found; add an explicit mapping"
        });
      }
    }
  }

  const characterIds = [...new Set(plan.characters.map(character => character.id))];
  const limitations = [];
  if (characterIds.length !== 1) {
    limitations.push("This executor milestone supports one character rig per scene plan; multi-character scene composition is not enabled yet.");
  }
  if (unmatched.length) {
    limitations.push("Every beat must map to a real animation clip before execution; unmatched beats are never silently skipped.");
  }

  return {
    matchVersion: 1,
    readyForExecution: unmatched.length === 0 && characterIds.length === 1,
    characterCount: characterIds.length,
    matches,
    unmatched,
    limitations
  };
}
