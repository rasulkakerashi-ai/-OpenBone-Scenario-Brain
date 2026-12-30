import { readFile } from "node:fs/promises";
import { matchPlanToAnimations } from "./action-matcher.js";

function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`OpenBone returned invalid JSON for ${label}.`);
  }
}


function normalizeCharacterText(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[\\u064A]/gu, "ی").replace(/[\\u0643]/gu, "ک")
    .replace(/[_-]+/gu, " ").replace(/\\s+/gu, " ").trim();
}

/**
 * Resolve the horizontal travel direction for approach/retreat gestures.
 * An explicitly named character wins; otherwise the nearest staged partner
 * is used, with the dialogue focus direction as a final fallback.
 */
export function inferCharacterTravelDirection(beat, plan, rigs, type = "approach") {
  const current = rigs?.[beat?.characterId];
  const currentX = Number(current?.x);
  const fallback = Math.sign(current?.gazeDirection ?? 0) || 1;
  if (!Number.isFinite(currentX)) return fallback;
  const others = (plan?.characters ?? [])
    .filter(character => character.id !== beat.characterId)
    .map(character => ({ character, rig: rigs?.[character.id] }))
    .filter(item => Number.isFinite(Number(item.rig?.x)));
  if (!others.length) return fallback;
  const content = normalizeCharacterText(beat?.content);
  const named = others.find(({ character }) => [character.id, character.name]
    .some(value => {
      const token = normalizeCharacterText(value);
      return token.length > 1 && content.includes(token);
    }));
  const target = named ?? others.sort((a, b) =>
    Math.abs(Number(a.rig.x) - currentX) - Math.abs(Number(b.rig.x) - currentX)
  )[0];
  const towardPartner = Math.sign(Number(target.rig.x) - currentX) || fallback;
  return type === "retreat" ? -towardPartner : towardPartner;
}

/**
 * Estimate a safe horizontal travel distance from the actor to the addressed
 * or nearest staged partner. Approach stops short of the partner; retreat
 * opens the gap without crossing the stage. Unknown layouts retain the
 * conservative legacy distance.
 */
export function inferCharacterTravelDistance(beat, plan, rigs, type = "approach") {
  const currentX = Number(rigs?.[beat?.characterId]?.x);
  if (!Number.isFinite(currentX)) return type === "retreat" ? 105 : 105;
  const content = normalizeCharacterText(beat?.content);
  const candidates = (plan?.characters ?? [])
    .filter(character => character.id !== beat.characterId)
    .map(character => ({ character, x: Number(rigs?.[character.id]?.x) }))
    .filter(item => Number.isFinite(item.x));
  if (!candidates.length) return 105;
  const named = candidates.find(({ character }) => [character.id, character.name].some(value => {
    const token = normalizeCharacterText(value);
    return token.length > 1 && content.includes(token);
  }));
  const target = named ?? candidates.sort((a, b) =>
    Math.abs(a.x - currentX) - Math.abs(b.x - currentX)
  )[0];
  const gap = Math.abs(target.x - currentX);
  if (type === "approach") return Number(Math.max(0, Math.min(105, gap - 110)).toFixed(2));
  if (type === "retreat") return Number(Math.max(35, Math.min(140, 180 - gap)).toFixed(2));
  return 105;
}

function descendantsOf(bones, rootId) {
  const found = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const bone of bones) {
      if (bone.parent && found.has(bone.parent) && !found.has(bone.id)) {
        found.add(bone.id);
        changed = true;
      }
    }
  }
  return bones.filter(bone => found.has(bone.id) && bone.id !== rootId);
}

/**
 * Import each scenario character as a separate rig under the stage root.
 * The stage must be a normal OpenBone project; source rigs remain untouched.
 */
export async function importCharacterRigs(client, plan, characterProjects, stageRootId, call, onMutation = () => {}, options = {}) {
  const ids = new Set(plan.characters.map(character => character.id));
  for (const id of Object.keys(characterProjects)) {
    if (!ids.has(id)) throw new Error(`Character project supplied for undeclared character "${id}".`);
  }
  for (const character of plan.characters) {
    if (!characterProjects[character.id]) {
      throw new Error(`Multi-character build needs a rig project for "${character.id}". Supply --character ${character.id}=path/to/rig.obone.`);
    }
  }

  const result = {};
  const stageBlocking = planDialogueBlocking(plan, options.characterOrder);
  const characterOrder = stageBlocking.order;
  const count = characterOrder.length;
  for (let index = 0; index < plan.characters.length; index += 1) {
    const character = plan.characters[index];
    const projectPath = characterProjects[character.id];
    let source;
    try {
      source = JSON.parse(await readFile(projectPath, "utf8"));
    } catch (error) {
      throw new Error(`Could not read "${character.id}" rig project as an OpenBone JSON .obone file: ${error.message}`);
    }
    if (!source?.skeleton?.bones || !Array.isArray(source.animations)) {
      throw new Error(`Rig project for "${character.id}" is not a valid OpenBone document.`);
    }

    const before = parseJson(await call(client, "get_document", { section: "skeleton" }), "stage skeleton before character import");
    const beforeIds = new Set((before.bones ?? []).map(bone => bone.id));
    const beforeSlotIds = new Set((before.slots ?? []).map(slot => slot.id));
    const animationNames = source.animations.map(animation => animation.name).filter(Boolean);
    const report = parseJson(await call(client, "import_data", {
      document: projectPath,
      skeleton: true,
      animations: animationNames,
      onConflict: "rename"
    }), `importing character "${character.id}"`);
    onMutation();

    const after = parseJson(await call(client, "get_document", { section: "skeleton" }), "stage skeleton after character import");
    const afterDocument = parseJson(await call(client, "get_document", { section: "all" }), "stage document after character import");
    const afterSkeleton = afterDocument.skeleton ?? afterDocument;
    const added = (afterSkeleton.bones ?? after.bones ?? []).filter(bone => !beforeIds.has(bone.id));
    const roots = added.filter(bone => bone.parent === stageRootId);
    if (roots.length !== 1) {
      throw new Error(`OpenBone imported "${character.id}" but its rig root could not be identified unambiguously (found ${roots.length}).`);
    }
    const root = roots[0];
    const x = stageBlocking.positions[character.id];
    if (!Number.isFinite(x)) throw new Error('Character "' + character.id + '" is missing from the stable stage positions.');
    await call(client, "update_bone", { bone: root.id, x });
    // Keep the in-memory rig descriptor aligned with OpenBone's updated stage root.
    // Procedural timelines use these values as their absolute starting coordinates.
    root.x = x;
    onMutation();

    const rigBones = descendantsOf(afterSkeleton.bones ?? after.bones ?? [], root.id);
    const rigBoneIds = new Set([root.id, ...rigBones.map(bone => bone.id)]);
    // Slot ownership can be remapped independently of bone IDs during import.
    // Identify this import's slots by the stage-before/stage-after ID delta;
    // this is reliable even when OpenBone rewrites slot.bone references.
    const addedSlots = (afterSkeleton.slots ?? after.slots ?? []).filter(slot => !beforeSlotIds.has(slot.id));
    const defaultSkin = (source.skeleton.skins ?? []).find(skin => skin.name === "default") ?? source.skeleton.skins?.[0];
    const facialSlots = {};
    const stageSlots = afterSkeleton.slots ?? after.slots ?? [];
    if ((source.skeleton.slots ?? []).some(slot => /mouth/iu.test(String(slot.name ?? "")))) {
      console.log("SCENARIO_BRAIN_FACIAL_SLOT_DIAGNOSTIC", JSON.stringify({
        characterId: character.id,
        sourceSlots: (source.skeleton.slots ?? []).filter(slot => /mouth/iu.test(String(slot.name ?? ""))).map(slot => ({ id: slot.id, name: slot.name, bone: slot.bone })),
        sourceSkinKeys: Object.keys(defaultSkin?.attachments ?? {}),
        sourceMouthAttachments: defaultSkin?.attachments?.[(source.skeleton.slots ?? []).find(slot => /mouth/iu.test(String(slot.name ?? "")) )?.id] ?? null,
        mappedMouthCandidates: stageSlots.filter(slot => /mouth/iu.test(String(slot.name ?? ""))).map(slot => ({ id: slot.id, name: slot.name, bone: slot.bone, isAdded: !beforeSlotIds.has(slot.id) })),
        afterSlotCount: stageSlots.length,
        beforeSlotCount: beforeSlotIds.size,
        afterMouthSlots: stageSlots.filter(slot => /mouth/iu.test(String(slot.name ?? ""))).map(slot => ({ id: slot.id, name: slot.name, bone: slot.bone })),
        addedSlotCount: addedSlots.length
      }));
    }
    // OpenBone may rename imported slots. The ID delta identifies slots added
    // by this import; a name-prefix fallback handles renamed facial slots.
    const resolveImportedSlot = sourceSlot => addedSlots.find(slot => slot.name === sourceSlot.name) ??
      stageSlots.find(slot => !beforeSlotIds.has(slot.id) &&
        String(slot.name ?? "").toLowerCase().startsWith(String(sourceSlot.name ?? "").toLowerCase()));
    for (const sourceSlot of source.skeleton.slots ?? []) {
      const sourceBoneName = (source.skeleton.bones ?? []).find(bone => bone.id === sourceSlot.bone)?.name;
      const importedBone = [root, ...rigBones].find(bone => bone.name === sourceBoneName);
      // OpenBone may remap imported bone IDs (and slot ownership) while
      // importing a rig. Prefer the exact slot name, then resolve facial
      // slots from the newly-added imported slots without assuming IDs match.
      const importedSlot = addedSlots.find(slot => slot.name === sourceSlot.name && (!importedBone || slot.bone === importedBone.id)) ??
        resolveImportedSlot(sourceSlot);
      const attachments = Object.keys(defaultSkin?.attachments?.[sourceSlot.id] ?? {});
      if (/mouth/iu.test(String(sourceSlot.name ?? "")) || attachments.some(name => /^mouth_/u.test(name))) {
        if (attachments.length && importedSlot?.id) {
          facialSlots.mouth = { id: importedSlot.id, name: importedSlot.name, attachments };
        }
      }
      // Register eyebrow slots only when their default skin has authored
      // variants; the acting planner will require named neutral/emotion art.
      if (/(?:eyebrow|brow)/iu.test(String(sourceSlot.name ?? "")) &&
          attachments.length > 1 && importedSlot?.id) {
        facialSlots.brows ??= [];
        facialSlots.brows.push({
          id: importedSlot.id,
          name: importedSlot.name,
          attachments
        });
      }
      // Only register eye-white slots with a real closed-eye attachment in
      // the source rig's default skin. Iris/glint slots are never blinked.
      if (/(?:eye.*white|white.*eye)/iu.test(String(sourceSlot.name ?? "")) &&
          attachments.includes("eye-closed") && importedSlot?.id) {
        facialSlots.eyes ??= [];
        facialSlots.eyes.push({
          id: importedSlot.id,
          name: importedSlot.name,
          attachments
        });
      }
    }
    if (!rigBones.length) throw new Error(`Imported rig "${character.id}" contains no child bones.`);
    const gazeTargetId = stageBlocking.gazeTargets?.[character.id] ??
      stageBlocking.focusPair.find(id => id !== character.id && stageBlocking.focusPair.includes(character.id));
    const gazeDirection = gazeTargetId
      ? Math.sign(stageBlocking.positions[gazeTargetId] - x)
      : 0;
    result[character.id] = {
      rootId: root.id,
      rootName: root.name,
      x,
      gazeTargetId: gazeTargetId ?? null,
      gazeDirection,
      facialSlots,
      // Keep the imported character container root in the motion rig: stage travel must move the entire character, not only its pelvis.
      bones: [root, ...rigBones],
      animationIds: (report.animations ?? []).map(animation => animation.id).filter(Boolean),
      importedAnimations: report.animations ?? []
    };
  }
  return result;
}

/**
 * Pick the most frequent dialogue exchange as the visual focus pair.
 * Keep an explicitly supplied cast order untouched; otherwise place the pair
 * next to one another near the middle of the stage.
 */
export function planDialogueBlocking(plan, preferredOrder) {
  const baseOrder = preferredOrder?.length ? [...preferredOrder] : plan.characters.map(character => character.id);
  const characterIndex = new Map(plan.characters.map((character, index) => [character.id, index]));
  const exchanges = new Map();
  const directedFocus = new Map();
  const addFocus = (from, to) => {
    if (!from || !to || from === to) return;
    const partners = directedFocus.get(from) ?? new Map();
    partners.set(to, (partners.get(to) ?? 0) + 1);
    directedFocus.set(from, partners);
  };

  for (const scene of plan.scenes ?? []) {
    const dialogue = (scene.beats ?? [])
      .filter(beat => beat.kind === "dialogue")
      .sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || String(a.id).localeCompare(String(b.id)));
    for (let index = 0; index < dialogue.length; index += 1) {
      const current = dialogue[index];
      const hasExplicitRecipients = Array.isArray(current.targetCharacterIds) && current.targetCharacterIds.length > 0;
      const recipients = hasExplicitRecipients
        ? current.targetCharacterIds
        : plan.characters.length === 2
          ? plan.characters.filter(character => character.id !== current.characterId).map(character => character.id)
          : [];
      for (const recipient of recipients) {
        if (!characterIndex.has(recipient) || recipient === current.characterId) continue;
        addFocus(current.characterId, recipient);
        addFocus(recipient, current.characterId);
        const pair = [current.characterId, recipient];
        const key = [...pair].sort().join("|");
        const existing = exchanges.get(key) ?? { pair, count: 0 };
        existing.count += 1;
        exchanges.set(key, existing);
      }
      if (hasExplicitRecipients) continue;
      const next = dialogue[index + 1];
      if (!next || !current.characterId || !next.characterId || current.characterId === next.characterId) continue;
      const gap = (next.start ?? 0) - ((current.start ?? 0) + (current.duration ?? 0));
      if (gap > 8) continue;
      const pair = [current.characterId, next.characterId];
      const key = [...pair].sort().join("|");
      const existing = exchanges.get(key) ?? { pair, count: 0 };
      existing.count += 1;
      exchanges.set(key, existing);
      addFocus(current.characterId, next.characterId);
      addFocus(next.characterId, current.characterId);
    }
  }

  const focus = [...exchanges.values()].sort((a, b) =>
    b.count - a.count ||
    (characterIndex.get(a.pair[0]) ?? Number.MAX_SAFE_INTEGER) - (characterIndex.get(b.pair[0]) ?? Number.MAX_SAFE_INTEGER) ||
    (characterIndex.get(a.pair[1]) ?? Number.MAX_SAFE_INTEGER) - (characterIndex.get(b.pair[1]) ?? Number.MAX_SAFE_INTEGER)
  )[0];
  let order = baseOrder;
  if (focus && !preferredOrder?.length) {
    const focusIds = new Set(focus.pair);
    // Keep the declared cast order stable while moving the focus pair together.
    const pairInCastOrder = baseOrder.filter(id => focusIds.has(id));
    const remaining = baseOrder.filter(id => !focusIds.has(id));
    const insertAt = Math.floor(remaining.length / 2);
    order = [...remaining.slice(0, insertAt), ...pairInCastOrder, ...remaining.slice(insertAt)];
  }
  const positions = Object.fromEntries(order.map((id, index) => [id, Math.round((index - (order.length - 1) / 2) * 140)]));
  const gazeTargets = {};
  for (const [id, partners] of directedFocus) {
    const ranked = [...partners.entries()].sort((a, b) =>
      b[1] - a[1] ||
      Math.abs((positions[a[0]] ?? 0) - (positions[id] ?? 0)) - Math.abs((positions[b[0]] ?? 0) - (positions[id] ?? 0)) ||
      (characterIndex.get(a[0]) ?? Number.MAX_SAFE_INTEGER) - (characterIndex.get(b[0]) ?? Number.MAX_SAFE_INTEGER)
    );
    if (ranked.length) gazeTargets[id] = ranked[0][0];
  }
  return { order, focusPair: focus?.pair ?? [], exchangeCount: focus?.count ?? 0, positions, gazeTargets };
}
/** Match each character's beats only against that character's imported clips. */
export function matchPlanByCharacter(plan, animations, rigs, customMap = {}) {
  const matches = [];
  const unmatched = [];
  const limitations = [];

  for (const character of plan.characters) {
    const scenes = plan.scenes
      .map(scene => ({ ...scene, beats: scene.beats.filter(beat => beat.characterId === character.id) }))
      .filter(scene => scene.beats.length);
    if (!scenes.length) continue;
    const subplan = { ...plan, characters: [character], scenes };
    const rig = rigs?.[character.id];
    const available = rig
      ? animations.filter(animation => rig.animationIds.includes(animation.id))
      : animations;
    const result = matchPlanToAnimations(subplan, available, customMap);
    matches.push(...result.matches);
    unmatched.push(...result.unmatched);
    limitations.push(...result.limitations);
  }

  return {
    matchVersion: 2,
    readyForExecution: unmatched.length === 0 && limitations.length === 0,
    characterCount: plan.characters.length,
    matches,
    unmatched,
    limitations: [...new Set(limitations)]
  };
}
