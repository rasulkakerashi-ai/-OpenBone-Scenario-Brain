const LABELS = {
  title: ["title", "عنوان"],
  character: ["character", "شخصیت"],
  scene: ["scene", "صحنه"],
  action: ["action", "کنش"],
  dialogue: ["dialogue", "گفتگو", "گفت‌وگو"]
};

const labelPattern = Object.entries(LABELS)
  .flatMap(([kind, names]) => names.map(name => [name, kind]))
  .sort((a, b) => b[0].length - a[0].length);

function splitFields(value) {
  return value.split("|").map(part => part.trim());
}

function parseNumber(raw, lineNumber, label, allowZero = false) {
  if (raw === undefined || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 3600 || (!allowZero && value === 0)) {
    throw new Error(`Line ${lineNumber}: ${label} must be a ${allowZero ? "non-negative" : "positive"} number no greater than 3600 seconds.`);
  }
  return value;
}

export function validateScenarioObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Interpreted scenario must be a JSON object.");
  }
  const title = typeof value.title === "string" && value.title.trim() ? value.title.trim() : "Untitled scenario";
  if (!Array.isArray(value.characters) || value.characters.length === 0) {
    throw new Error("Scenario must declare at least one character.");
  }
  const characters = [];
  const ids = new Set();
  for (const [index, item] of value.characters.entries()) {
    if (!item || typeof item !== "object") throw new Error(`Character ${index + 1} is invalid.`);
    const id = String(item.id ?? "").trim();
    const name = String(item.name ?? "").trim();
    const role = String(item.role ?? "unspecified role").trim();
    if (!/^[\p{L}\p{N}_-]+$/u.test(id) || !name) {
      throw new Error(`Character ${index + 1} needs a valid id and name.`);
    }
    if (ids.has(id)) throw new Error(`Duplicate character id "${id}".`);
    ids.add(id);
    characters.push({ id, name, role: role || "unspecified role" });
  }

  if (!Array.isArray(value.scenes) || value.scenes.length === 0) {
    throw new Error("Scenario must contain at least one scene.");
  }
  const scenes = value.scenes.map((scene, sceneIndex) => {
    if (!scene || typeof scene !== "object") throw new Error(`Scene ${sceneIndex + 1} is invalid.`);
    const sceneTitle = String(scene.title ?? `Scene ${sceneIndex + 1}`).trim();
    if (!Array.isArray(scene.beats) || scene.beats.length === 0) {
      throw new Error(`Scene "${sceneTitle}" has no action or dialogue beats.`);
    }
    const beats = scene.beats.map((beat, beatIndex) => {
      if (!beat || !["action", "dialogue"].includes(beat.kind)) {
        throw new Error(`Scene "${sceneTitle}" beat ${beatIndex + 1} must be action or dialogue.`);
      }
      const characterId = String(beat.characterId ?? "").trim();
      const content = String(beat.content ?? "").trim();
      if (!ids.has(characterId)) {
        throw new Error(`Scene "${sceneTitle}" beat ${beatIndex + 1} references undeclared character "${characterId}".`);
      }
      if (!content) throw new Error(`Scene "${sceneTitle}" beat ${beatIndex + 1} has empty content.`);
      const duration = beat.duration;
      const at = beat.at;
      if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0 || duration > 3600)) {
        throw new Error(`Scene "${sceneTitle}" beat ${beatIndex + 1} has an invalid duration.`);
      }
      if (at !== undefined && (!Number.isFinite(at) || at < 0 || at > 3600)) {
        throw new Error(`Scene "${sceneTitle}" beat ${beatIndex + 1} has an invalid start time (at).`);
      }
      const targetCharacterIds = beat.targetCharacterIds === undefined ? undefined : beat.targetCharacterIds;
      if (targetCharacterIds !== undefined) {
        if (beat.kind !== "dialogue" || !Array.isArray(targetCharacterIds) || targetCharacterIds.some(id => typeof id !== "string" || !ids.has(id) || id === characterId)) {
          throw new Error(`Scene "${sceneTitle}" beat ${beatIndex + 1} has invalid dialogue recipients.`);
        }
      }
      return { kind: beat.kind, characterId, content, ...(duration === undefined ? {} : { duration }), ...(at === undefined ? {} : { at }), ...(targetCharacterIds === undefined ? {} : { targetCharacterIds: [...new Set(targetCharacterIds)] }) };
    });
    return { id: `scene-${sceneIndex + 1}`, title: sceneTitle, beats };
  });

  return { title, characters, scenes };
}

export function parseScenario(source) {
  if (typeof source !== "string" || !source.trim()) {
    throw new Error("Scenario is empty.");
  }

  const result = { title: "Untitled scenario", characters: [], scenes: [] };
  const characterIds = new Set();
  let currentScene = null;

  const ensureScene = () => {
    if (!currentScene) {
      currentScene = { id: "scene-1", title: "Scene 1", beats: [] };
      result.scenes.push(currentScene);
    }
    return currentScene;
  };

  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index].trim();
    if (!raw || raw.startsWith("//")) continue;

    const colon = raw.indexOf(":");
    if (colon < 1) throw new Error(`Line ${index + 1}: expected a directive followed by ':'.`);

    const label = raw.slice(0, colon).trim().toLocaleLowerCase();
    const entry = labelPattern.find(([name]) => name.toLocaleLowerCase() === label);
    if (!entry) throw new Error(`Line ${index + 1}: unknown directive "${raw.slice(0, colon)}".`);

    const kind = entry[1];
    const value = raw.slice(colon + 1).trim();
    if (!value) throw new Error(`Line ${index + 1}: "${label}" cannot be empty.`);

    if (kind === "title") {
      if (result.title !== "Untitled scenario") throw new Error(`Line ${index + 1}: title was already set.`);
      result.title = value;
      continue;
    }

    if (kind === "character") {
      const [id, name, role = "unspecified role"] = splitFields(value);
      if (!id || !name || !/^[\p{L}\p{N}_-]+$/u.test(id)) {
        throw new Error(`Line ${index + 1}: character format is "id | name | role".`);
      }
      if (characterIds.has(id)) throw new Error(`Line ${index + 1}: duplicate character id "${id}".`);
      characterIds.add(id);
      result.characters.push({ id, name, role });
      continue;
    }

    if (kind === "scene") {
      currentScene = {
        id: `scene-${result.scenes.length + 1}`,
        title: value,
        beats: []
      };
      result.scenes.push(currentScene);
      continue;
    }

    const fields = splitFields(value);
    const characterId = fields[0];
    const content = fields[1];
    const duration = parseNumber(fields[2], index + 1, "duration");
    const at = parseNumber(fields[3], index + 1, "start time (at)", true);
    const recipientField = fields[4];
    let targetCharacterIds;
    if (recipientField !== undefined) {
      const match = /^to=(.+)$/iu.exec(recipientField);
      if (kind !== "dialogue" || !match) throw new Error(`Line ${index + 1}: the fifth field is only valid for dialogue and must be "to=character_id[,character_id]".`);
      targetCharacterIds = [...new Set(match[1].split(",").map(id => id.trim()).filter(Boolean))];
      if (!targetCharacterIds.length || targetCharacterIds.some(id => !characterIds.has(id) || id === characterId)) {
        throw new Error(`Line ${index + 1}: dialogue recipients must be declared characters other than the speaker.`);
      }
    }
    if (fields.length < 2 || !characterId || !content || fields.length > 5) {
      throw new Error(`Line ${index + 1}: ${kind} format is "character_id | content | optional_duration | optional_start_time | optional_to=character_id[,character_id]".`);
    }
    if (!characterIds.has(characterId)) {
      throw new Error(`Line ${index + 1}: character "${characterId}" must be declared before use.`);
    }

    ensureScene().beats.push({
      kind,
      characterId,
      content,
      ...(duration === undefined ? {} : { duration }),
      ...(at === undefined ? {} : { at }),
      ...(targetCharacterIds === undefined ? {} : { targetCharacterIds })
    });
  }

  if (result.scenes.length === 0) {
    throw new Error("Scenario has no scene or beats.");
  }
  for (const scene of result.scenes) {
    if (scene.beats.length === 0) throw new Error(`Scene "${scene.title}" has no action or dialogue beats.`);
  }
  if (result.characters.length === 0) throw new Error("Scenario has no declared characters.");

  return result;
}
