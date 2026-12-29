function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[\\u064A]/gu, "ی").replace(/[\\u0643]/gu, "ک");
}

/**
 * Build native, attachment-based facial acting only from variants present in
 * the imported rig. Mouth emotion and eye blinks use separate slots, so they
 * can coexist without changing skins, outfits, or the character's design.
 */
export function planNativeFacialActingPass(beat, facialSlots, duration = 1) {
  const end = Math.max(0.08, Number(duration) || 1);
  const content = normalize(beat?.content);
  const tasks = [];
  const mouth = facialSlots?.mouth;
  if (mouth?.id && Array.isArray(mouth.attachments)) {
    const available = new Set(mouth.attachments);
    let expression = null;

    if (/(?:surpris|astonish|gasp|really|wow|چی[؟?!]|واقعاً|عجب)/u.test(content)) expression = "mouth_round";
    else if (/(?:nod|agree|yes|exactly|happy|smil|خوشحال|موافق|درسته|آره|بله)/u.test(content)) expression = "mouth_wide";
    else if (/(?:sad|sorry|cry|upset|ناراحت|گریه|متأسف)/u.test(content)) expression = "mouth_small";
    else if (/(?:angry|furious|mad|عصبانی|خشمگین)/u.test(content)) expression = "mouth_closed";

    const neutral = ["mouth_rest", "mouth_closed"].find(name => available.has(name));
    if (expression && available.has(expression) && neutral && expression !== neutral) {
      const hold = Math.min(end * 0.72, Math.max(0.18, end * 0.48));
      tasks.push({
        tool: "set_keys",
        arguments: {
          target: "slot",
          id: mouth.id,
          property: "attachment",
          keys: [
            { time: 0, value: neutral, curve: "easeInOut" },
            { time: Number((end * 0.16).toFixed(4)), value: expression, curve: "easeInOut" },
            { time: Number(hold.toFixed(4)), value: expression, curve: "easeInOut" },
            { time: end, value: neutral, curve: "easeInOut" }
          ],
          replace: true
        },
        expression
      });
    }
  }

  // Animate brows only when the imported default skin contains explicit
  // neutral and emotional variants. Never switch whole skins or infer artwork.
  const browAttachments = (facialSlots?.brows ?? []).flatMap(brow => {
    if (!brow?.id || !Array.isArray(brow.attachments)) return [];
    const names = brow.attachments;
    const find = (patterns) => names.find(name => patterns.some(pattern => pattern.test(String(name).toLocaleLowerCase())));
    const neutral = find([/^(?:eyebrow|brow)[_-]?(?:rest|neutral|normal)$/u]);
    if (!neutral) return [];
    let emotional = null;
    if (/(?:surpris|astonish|gasp|wow|چی[؟?!]|واقعاً|عجب)/u.test(content)) {
      emotional = find([/(?:raised|up|surpris|astonish)/u]);
    } else if (/(?:sad|sorry|cry|upset|ناراحت|گریه|متأسف)/u.test(content)) {
      emotional = find([/(?:sad|inner[_-]?up|concern)/u]);
    } else if (/(?:angry|furious|mad|عصبانی|خشمگین)/u.test(content)) {
      emotional = find([/(?:angry|furrow|down|frown)/u]);
    } else if (/(?:agree|yes|exactly|happy|smil|خوشحال|موافق|درسته|آره|بله)/u.test(content)) {
      emotional = find([/(?:happy|soft|raised)/u]);
    }
    if (!emotional || emotional === neutral) return [];
    const hold = Math.min(end * 0.72, Math.max(0.18, end * 0.48));
    return [{
      tool: "set_keys",
      arguments: {
        target: "slot",
        id: brow.id,
        property: "attachment",
        keys: [
          { time: 0, value: neutral, curve: "easeInOut" },
          { time: Number((end * 0.16).toFixed(4)), value: emotional, curve: "easeInOut" },
          { time: Number(hold.toFixed(4)), value: emotional, curve: "easeInOut" },
          { time: end, value: neutral, curve: "easeInOut" }
        ],
        replace: true
      },
      expression: "brow_" + emotional
    }];
  });
  tasks.push(...browAttachments);

  // Two short, asynchronous-looking blinks on the eye-white slots. The
  // imported default skin must explicitly contain both open and closed art.
  for (const eye of facialSlots?.eyes ?? []) {
    if (!eye?.id || !Array.isArray(eye.attachments)) continue;
    const closed = eye.attachments.includes("eye-closed") ? "eye-closed" : null;
    const open = eye.attachments.find(name => name !== closed);
    if (!closed || !open) continue;
    const blinkA = end * 0.34;
    const blinkB = end * 0.73;
    const closeA = Math.min(end, blinkA + Math.min(0.075, end * 0.06));
    const openA = Math.min(end, blinkA + Math.min(0.15, end * 0.12));
    const closeB = Math.min(end, blinkB + Math.min(0.075, end * 0.06));
    const openB = Math.min(end, blinkB + Math.min(0.15, end * 0.12));
    tasks.push({
      tool: "set_keys",
      arguments: {
        target: "slot",
        id: eye.id,
        property: "attachment",
        keys: [
          { time: 0, value: open, curve: "easeInOut" },
          { time: Number(blinkA.toFixed(4)), value: open, curve: "easeInOut" },
          { time: Number(closeA.toFixed(4)), value: closed, curve: "easeInOut" },
          { time: Number(openA.toFixed(4)), value: open, curve: "easeInOut" },
          { time: Number(blinkB.toFixed(4)), value: open, curve: "easeInOut" },
          { time: Number(closeB.toFixed(4)), value: closed, curve: "easeInOut" },
          { time: Number(openB.toFixed(4)), value: open, curve: "easeInOut" },
          { time: end, value: open, curve: "easeInOut" }
        ],
        replace: true
      },
      expression: "blink"
    });
  }
  return tasks;
}


/**
 * Plan facial keys against the per-beat clips that the state machine will
 * actually play. This includes imported/reused source animations after their
 * occurrence copies have been created, not only procedurally generated clips.
 */
export function planNativeFacialActingForMatches({ plan, matching, characterRigs }) {
  const beats = new Map((plan?.scenes ?? []).flatMap(scene => scene.beats ?? []).map(beat => [beat.id, beat]));
  return (matching?.matches ?? []).flatMap(match => {
    const beat = beats.get(match.beatId);
    const expressiveAction = beat?.kind === "action" && /(?:surpris|astonish|gasp|nod|agree|yes|exactly|happy|smil|sad|sorry|cry|upset|angry|furious|mad|wow|چی[؟?!]|واقعاً|عجب|ناراحت|گریه|متأسف|عصبانی|خشمگین|خوشحال|موافق|درسته|آره|بله)/u.test(normalize(beat.content));
    if (!beat || (beat.kind !== "dialogue" && !expressiveAction)) return [];
    const slots = characterRigs?.[beat.characterId]?.facialSlots;
    if (!slots) return [];
    return planNativeFacialActingPass(beat, slots, match.animationDuration).map(task => ({
      ...task,
      beatId: beat.id,
      characterId: beat.characterId,
      animation: match.animationName
    }));
  });
}
