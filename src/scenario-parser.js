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

function parseDuration(raw, lineNumber) {
  if (raw === undefined || raw === "") return undefined;
  const duration = Number(raw);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 3600) {
    throw new Error(`Line ${lineNumber}: duration must be a number greater than 0 and no more than 3600 seconds.`);
  }
  return duration;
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
    const duration = parseDuration(fields[2], index + 1);
    if (fields.length < 2 || !characterId || !content || fields.length > 3) {
      throw new Error(`Line ${index + 1}: ${kind} format is "character_id | content | optional_duration".`);
    }
    if (!characterIds.has(characterId)) {
      throw new Error(`Line ${index + 1}: character "${characterId}" must be declared before use.`);
    }

    ensureScene().beats.push({
      kind,
      characterId,
      content,
      ...(duration === undefined ? {} : { duration })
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
