import { readFile } from "node:fs/promises";
import { matchPlanToAnimations } from "./action-matcher.js";

function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`OpenBone returned invalid JSON for ${label}.`);
  }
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
  const characterOrder = options.characterOrder ?? plan.characters.map(character => character.id);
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
    const animationNames = source.animations.map(animation => animation.name).filter(Boolean);
    const report = parseJson(await call(client, "import_data", {
      document: projectPath,
      skeleton: true,
      animations: animationNames,
      onConflict: "rename"
    }), `importing character "${character.id}"`);
    onMutation();

    const after = parseJson(await call(client, "get_document", { section: "skeleton" }), "stage skeleton after character import");
    const added = (after.bones ?? []).filter(bone => !beforeIds.has(bone.id));
    const roots = added.filter(bone => bone.parent === stageRootId);
    if (roots.length !== 1) {
      throw new Error(`OpenBone imported "${character.id}" but its rig root could not be identified unambiguously (found ${roots.length}).`);
    }
    const root = roots[0];
    const stageIndex = characterOrder.indexOf(character.id);
    if (stageIndex < 0) throw new Error('Character "' + character.id + '" is missing from the stable stage order.');
    const x = Math.round((stageIndex - (count - 1) / 2) * 140);
    await call(client, "update_bone", { bone: root.id, x });
    onMutation();

    const rigBones = descendantsOf(after.bones ?? [], root.id);
    if (!rigBones.length) throw new Error(`Imported rig "${character.id}" contains no child bones.`);
    result[character.id] = {
      rootId: root.id,
      rootName: root.name,
      x,
      bones: rigBones,
      animationIds: (report.animations ?? []).map(animation => animation.id).filter(Boolean),
      importedAnimations: report.animations ?? []
    };
  }
  return result;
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
