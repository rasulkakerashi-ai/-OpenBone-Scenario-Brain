const WORDS = new Set(["left","right","upper","lower","arm","forearm","hand","leg","thigh","shin","foot","feet","toe","torso","body","chest","hip","head","neck","jaw","eye","eyes","brow","mouth","hair","ear","ears","root","pelvis","shoulder","elbow","knee","ankle"]);
function tokens(value) {
  return String(value ?? "").normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/gu,"")
    .replace(/([a-z])([A-Z])/gu,"$1 $2").split(/[^a-z0-9]+/u).filter(Boolean);
}
function overlapScore(attachment, bone) {
  const a = new Set(tokens(attachment)), b = new Set(tokens(bone));
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const token of a) if (b.has(token)) common++;
  const meaningful = [...a].filter(x => WORDS.has(x));
  const sharedMeaningful = meaningful.filter(x => b.has(x)).length;
  const directionConflict = (a.has("left") && b.has("right")) || (a.has("right") && b.has("left"));
  if (directionConflict) return 0;
  const score = common / new Set([...a,...b]).size;
  return Math.round(Math.min(1, score + (sharedMeaningful ? 0.18 : 0)) * 100) / 100;
}

/**
 * Suggest only evidence-backed candidates from the imported OpenBone document.
 * This is advisory: no mapping is applied and ambiguous names remain unmapped.
 */
export function suggestCharacterMappings(structure = {}) {
  const bones = Array.isArray(structure.bones) ? structure.bones : [];
  const attachments = Array.isArray(structure.attachments) ? structure.attachments : [];
  const candidates = bones.map(b => ({ id: b?.id ?? null, name: b?.name ?? null })).filter(b => typeof b.name === "string" && b.name.length);
  const suggestions = attachments.map(attachment => {
    const scored = candidates.map(bone => ({ bone: bone.name, score: overlapScore(attachment.name, bone.name) }))
      .filter(item => item.score > 0).sort((a,b) => b.score-a.score || a.bone.localeCompare(b.bone)).slice(0,3);
    const top = scored[0]?.score ?? 0;
    return {
      skin: attachment.skin, slot: attachment.slot, attachment: attachment.name, type: attachment.type,
      candidates: scored,
      confidence: top >= 0.65 ? "high" : top >= 0.35 ? "medium" : top > 0 ? "low" : "none",
      requiresConfirmation: true
    };
  });
  return {
    status: "advisory-only",
    note: "Suggestions are based only on exact imported names. Confirm every slot, attachment, skin and bone before running native mesh tools.",
    counts: { attachments: attachments.length, suggestions: suggestions.filter(x => x.candidates.length).length, unmapped: suggestions.filter(x => !x.candidates.length).length },
    suggestions
  };
}
