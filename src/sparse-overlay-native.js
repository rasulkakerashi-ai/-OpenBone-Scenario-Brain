import { toolText } from "./openbone-client.js";

function parseResult(result, label) {
  const value = toolText(result);
  try { return JSON.parse(value); }
  catch { throw new Error("OpenBone returned invalid JSON for " + label + "."); }
}

/**
 * Materialize a previously validated sparse overlay using OpenBone's native
 * animation and additive state-machine layer operations.
 *
 * The caller owns transaction/undo policy. This function preflights every
 * required tool and validates the complete plan before making the first edit.
 */
export async function applySparseAdditiveOverlay(client, {
  stateMachine,
  layerName,
  animationName,
  plan
} = {}) {
  if (!client || typeof client.callTool !== "function") throw new TypeError("An OpenBone MCP client is required.");
  for (const [key, value] of Object.entries({ stateMachine, layerName, animationName })) {
    if (typeof value !== "string" || !value.trim()) throw new TypeError(key + " must be a non-empty string.");
  }
  if (!plan || plan.status !== "planned" || plan.blend !== "add" ||
      !Number.isFinite(plan.duration) || plan.duration <= 0 ||
      !Array.isArray(plan.tracks) || plan.tracks.length === 0) {
    throw new TypeError("A valid planned additive overlay is required.");
  }

  const tools = await client.listTools();
  const available = new Set((tools?.tools ?? []).map(tool => tool.name));
  for (const name of ["create_animation", "set_keys", "add_layer", "add_state"]) {
    if (!available.has(name)) throw new Error('OpenBone MCP is missing required tool "' + name + '".');
  }

  const tracks = plan.tracks.map((track, index) => {
    if (!track || typeof track.boneId !== "string" || !track.boneId ||
        !["x", "y", "rotation"].includes(track.property) ||
        !Number.isFinite(track.setupValue) || !Array.isArray(track.keys) || track.keys.length < 2) {
      throw new TypeError("Overlay track " + index + " is malformed.");
    }
    let previous = -Infinity;
    const keys = track.keys.map((key, keyIndex) => {
      if (!Number.isFinite(key?.time) || key.time < 0 || key.time > plan.duration ||
          key.time <= previous || !Number.isFinite(key.value)) {
        throw new TypeError("Overlay track " + index + " has invalid key " + keyIndex + ".");
      }
      previous = key.time;
      return { time: key.time, value: track.setupValue + key.value, curve: key.curve ?? "linear" };
    });
    return { boneId: track.boneId, property: track.property, keys };
  });

  const call = (name, args) => client.callTool({ name, arguments: args });
  const createdAnimation = parseResult(await call("create_animation", {
    name: animationName, duration: plan.duration
  }), "create overlay animation");
  for (const track of tracks) {
    await call("set_keys", {
      animation: animationName, target: "bone", id: track.boneId,
      property: track.property, keys: track.keys, replace: true
    });
  }
  const createdLayer = parseResult(await call("add_layer", {
    stateMachine, name: layerName, blend: "add"
  }), "create additive layer");
  const layer = createdLayer?.id ?? layerName;
  await call("add_state", {
    stateMachine, layer, name: layerName + "_active",
    type: "animation", animation: animationName, loop: true, speed: 1, entry: true
  });

  return {
    status: "applied",
    stateMachine,
    layer: layer,
    animation: createdAnimation?.id ?? animationName,
    blend: "add",
    tracks: tracks.length,
    bones: [...new Set(tracks.map(track => track.boneId))]
  };
}
