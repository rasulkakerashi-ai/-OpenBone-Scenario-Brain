function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[\\u064A]/gu, "ی").replace(/[\\u0643]/gu, "ک");
}

/**
 * Build a conservative native slot-attachment expression for rigs that
 * actually expose the required mouth variants. Never changes skin sets,
 * clothing, or slots that are absent from the imported character.
 */
export function planNativeFacialActingPass(beat, facialSlots, duration = 1) {
  const mouth = facialSlots?.mouth;
  if (!mouth?.id || !Array.isArray(mouth.attachments)) return [];
  const available = new Set(mouth.attachments);
  const content = normalize(beat?.content);
  let expression = null;

  if (/(?:surpris|astonish|gasp|really|wow|چی[؟?!]|واقعاً|عجب)/u.test(content)) expression = "mouth_round";
  else if (/(?:nod|agree|yes|exactly|happy|smil|خوشحال|موافق|درسته|آره|بله)/u.test(content)) expression = "mouth_wide";
  else if (/(?:sad|sorry|cry|upset|ناراحت|گریه|متأسف)/u.test(content)) expression = "mouth_small";
  else if (/(?:angry|furious|mad|عصبانی|خشمگین)/u.test(content)) expression = "mouth_closed";
  else return [];

  const neutral = ["mouth_rest", "mouth_closed"].find(name => available.has(name));
  if (!available.has(expression) || !neutral || expression === neutral) return [];
  const end = Math.max(0.08, Number(duration) || 1);
  const hold = Math.min(end * 0.72, Math.max(0.18, end * 0.48));
  return [{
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
  }];
}
