import { toolText } from "./openbone-client.js";

function parseResult(result, label) {
  const raw = toolText(result);
  try { return JSON.parse(raw); }
  catch { return { message: raw }; }
}

async function call(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  if (result?.isError) throw new Error(`OpenBone ${name} failed: ${toolText(result)}`);
  return parseResult(result, name);
}

const byId = list => new Map((Array.isArray(list) ? list : []).map(item => [item.id, item]));
const byName = list => new Map((Array.isArray(list) ? list : []).map(item => [item.name, item]));

function requireNames(source, target, label, names) {
  const missing = names.filter(name => !target.has(name));
  if (missing.length) throw new Error(`Cannot transfer native scene behavior: target is missing ${label}: ${missing.join(", ")}`);
}

export function inspectNativeBehaviorCompatibility(sourceDocument, targetDocument, machineName) {
  const machine = (sourceDocument?.stateMachines ?? []).find(item => item.name === machineName);
  if (!machine) throw new Error(`Source state machine not found: ${machineName}`);
  const sourceBones = new Set((sourceDocument?.skeleton?.bones ?? []).map(item => item.name));
  const targetBones = new Set((targetDocument?.skeleton?.bones ?? []).map(item => item.name));
  const sourceSlots = new Set((sourceDocument?.skeleton?.slots ?? []).map(item => item.name));
  const targetSlots = new Set((targetDocument?.skeleton?.slots ?? []).map(item => item.name));
  const scripts = byId(sourceDocument?.scripts);
  const inputs = byId(machine.inputs);
  const states = (machine.layers ?? []).flatMap(layer => layer.states ?? []);
  const animations = byId(sourceDocument?.animations);
  const requiredBones = new Set();
  const requiredSlots = new Set();
  const requiredAnimations = new Set();
  for (const id of machine.scripts ?? []) {
    const script = scripts.get(id);
    if (!script) throw new Error(`State machine references missing script: ${id}`);
    for (const match of script.code.matchAll(/ob\.(?:bone|setBone)\(\s*["']([^"']+)["']/g)) requiredBones.add(match[1]);
    for (const match of script.code.matchAll(/["']bone["']\s*:\s*["']([^"']+)["']/g)) requiredBones.add(match[1]);
    const feet = script.code.match(/(?:const|let)\s+feet\s*=\s*\[([\s\S]*?)\]/);
    if (feet) for (const match of feet[1].matchAll(/["']([^"']+)["']/g)) requiredBones.add(match[1]);
  }
  for (const state of states) {
    if (state.animation) requiredAnimations.add(animations.get(state.animation)?.name ?? state.animation);
    for (const item of state.blend ?? []) requiredAnimations.add(animations.get(item.animation)?.name ?? item.animation);
  }
  for (const layer of machine.layers ?? []) {
    for (const transition of layer.transitions ?? []) {
      for (const condition of transition.conditions ?? []) {
        if (!inputs.has(condition.input)) throw new Error(`Transition references missing input: ${condition.input}`);
      }
    }
  }
  for (const listener of machine.listeners ?? []) {
    if (listener.slot) {
      const slot = sourceSlots.has(listener.slot) ? listener.slot : (sourceDocument?.skeleton?.slots ?? []).find(s => s.id === listener.slot)?.name;
      if (slot) requiredSlots.add(slot);
    }
  }
  const missingBones = [...requiredBones].filter(name => !targetBones.has(name));
  const missingSlots = [...requiredSlots].filter(name => !targetSlots.has(name));
  const targetAnimations = new Set((targetDocument?.animations ?? []).map(item => item.name));
  const missingAnimations = [...requiredAnimations].filter(name => !targetAnimations.has(name));
  return {
    compatible: !missingBones.length && !missingSlots.length && !missingAnimations.length,
    machine: machine.name,
    scripts: (machine.scripts ?? []).map(id => scripts.get(id)?.name).filter(Boolean),
    requiredBones: [...requiredBones],
    requiredSlots: [...requiredSlots],
    requiredAnimations: [...requiredAnimations],
    missingBones, missingSlots, missingAnimations
  };
}

/**
 * Rebuild a donor's existing OpenBone scripts and state machine on a compatible
 * target rig using only native editor tools. Does not copy or synthesize keys.
 */
export async function transferNativeSceneBehavior(client, options = {}) {
  const { sourceDocument, targetDocument, machineName } = options;
  if (!sourceDocument || !targetDocument || !machineName) throw new Error("Source document, target document and state-machine name are required.");
  const compatibility = inspectNativeBehaviorCompatibility(sourceDocument, targetDocument, machineName);
  if (!compatibility.compatible) {
    throw new Error("Native scene behavior is not compatible with this target rig. " + JSON.stringify({
      missingBones: compatibility.missingBones,
      missingSlots: compatibility.missingSlots,
      missingAnimations: compatibility.missingAnimations
    }));
  }
  const machine = sourceDocument.stateMachines.find(item => item.name === machineName);
  const scriptMap = byId(sourceDocument.scripts);
  const animationMap = byId(sourceDocument.animations);
  const inputMap = byId(machine.inputs);
  const slotMap = byId(sourceDocument.skeleton?.slots);
  const machineTarget = options.targetMachineName ?? `${machineName}_Imported`;
  const createdScripts = new Map();

  for (const id of machine.scripts ?? []) {
    const source = scriptMap.get(id);
    const created = await call(client, "add_script", { name: source.name, code: source.code });
    const parsedId = created.id ?? created.script?.id ?? source.name;
    createdScripts.set(id, parsedId);
  }

  await call(client, "create_state_machine", { name: machineTarget, layerName: machine.layers?.[0]?.name ?? "Layer 1" });
  for (const input of machine.inputs ?? []) {
    await call(client, "add_input", {
      stateMachine: machineTarget, name: input.name, type: input.type,
      ...(input.default !== undefined ? { default: input.default } : {}),
      ...(input.mutes !== undefined ? { mutes: input.mutes } : {})
    });
  }

  const layerNames = [];
  for (let index = 0; index < (machine.layers ?? []).length; index++) {
    const sourceLayer = machine.layers[index];
    const layerName = index === 0 ? (sourceLayer.name ?? "Layer 1") : sourceLayer.name ?? `Layer ${index + 1}`;
    if (index > 0) await call(client, "add_layer", {
      stateMachine: machineTarget, name: layerName, blend: sourceLayer.blend ?? "replace"
    });
    layerNames.push(layerName);
    for (const state of sourceLayer.states ?? []) {
      const args = { stateMachine: machineTarget, layer: layerName, name: state.name, type: state.type ?? "animation" };
      if (state.animation) args.animation = animationMap.get(state.animation)?.name ?? state.animation;
      if (state.loop !== undefined) args.loop = state.loop;
      if (state.speed !== undefined) args.speed = state.speed;
      if (state.blendInput) args.blendInput = inputMap.get(state.blendInput)?.name ?? state.blendInput;
      if (state.blend) args.blend = state.blend.map(item => ({
        animation: animationMap.get(item.animation)?.name ?? item.animation, value: item.value
      }));
      if (state.id === sourceLayer.entry) args.entry = true;
      if (state.onComplete) args.onComplete = (sourceLayer.states ?? []).find(s => s.id === state.onComplete)?.name ?? state.onComplete;
      if (state.x !== undefined) args.x = state.x;
      if (state.y !== undefined) args.y = state.y;
      await call(client, "add_state", args);
    }
  }

  for (const binding of machine.bindings ?? []) {
    await call(client, "add_binding", {
      stateMachine: machineTarget,
      input: inputMap.get(binding.input)?.name ?? binding.input,
      target: binding.target,
      object: binding.object,
      property: binding.property,
      ...(binding.inMin !== undefined ? { inMin: binding.inMin } : {}),
      ...(binding.inMax !== undefined ? { inMax: binding.inMax } : {}),
      outMin: binding.outMin,
      outMax: binding.outMax
    });
  }

  for (let index = 0; index < (machine.layers ?? []).length; index++) {
    const sourceLayer = machine.layers[index];
    const layerName = layerNames[index];
    for (const transition of sourceLayer.transitions ?? []) {
      const stateName = id => id === "@any" ? "@any" : (sourceLayer.states ?? []).find(s => s.id === id)?.name ?? id;
      await call(client, "add_transition", {
        stateMachine: machineTarget, layer: layerName,
        from: stateName(transition.from), to: stateName(transition.to),
        conditions: (transition.conditions ?? []).map(condition => ({
          input: inputMap.get(condition.input)?.name ?? condition.input,
          ...(condition.op ? { op: condition.op } : {}),
          ...(condition.value !== undefined ? { value: condition.value } : {})
        })),
        ...(transition.duration !== undefined ? { duration: transition.duration } : {}),
        ...(transition.curve !== undefined ? { curve: transition.curve } : {}),
        ...(transition.exitTime !== undefined && transition.exitTime !== null ? { exitTime: transition.exitTime } : {})
      });
    }
  }

  for (const listener of machine.listeners ?? []) {
    await call(client, "add_listener", {
      stateMachine: machineTarget,
      ...(listener.name ? { name: listener.name } : {}),
      ...(listener.slot ? { slot: slotMap.get(listener.slot)?.name ?? listener.slot } : {}),
      event: listener.event,
      actions: (listener.actions ?? []).map(action => ({
        ...action,
        ...(action.input ? { input: inputMap.get(action.input)?.name ?? action.input } : {}),
        ...(action.script ? { script: createdScripts.get(action.script) ?? scriptMap.get(action.script)?.name ?? action.script } : {})
      }))
    });
  }
  for (const [sourceId, createdId] of createdScripts) {
    await call(client, "attach_script", { stateMachine: machineTarget, script: createdId });
  }

  return { status: "transferred", machine: machineTarget, compatibility, scripts: [...createdScripts.keys()].map(id => scriptMap.get(id)?.name) };
}
