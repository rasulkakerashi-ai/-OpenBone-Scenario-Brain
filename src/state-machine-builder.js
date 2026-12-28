import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { connectOpenBone, toolText } from "./openbone-client.js";
import { matchPlanToAnimations } from "./action-matcher.js";

function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`OpenBone returned invalid JSON for ${label}.`);
  }
}

function ensureNoValidationIssues(value) {
  if (value === "No issues found.") return;
  const parsed = parseJson(value, "validation");
  if (Array.isArray(parsed) && parsed.length === 0) return;
  if (Array.isArray(parsed) && parsed.length > 0) {
    throw new Error(`OpenBone validation found ${parsed.length} issue(s); no animation changes were made.`);
  }
  throw new Error(`OpenBone validation did not return a clean result: ${value}`);
}

function safeName(value) {
  const ascii = String(value).normalize("NFKD").replace(/[^a-zA-Z0-9]+/gu, "_").replace(/^_+|_+$/gu, "").toLowerCase();
  return (ascii || "scenario").slice(0, 40);
}

async function call(client, name, args = {}) {
  return toolText(await client.callTool({ name, arguments: args }));
}

export async function buildSequenceWithClient(client, projectPath, plan, options = {}) {
  const tools = await client.listTools();
  const available = new Set(tools.tools.map(tool => tool.name));
  const required = [
    "open_project", "get_document", "validate", "create_state_machine",
    "add_state", "simulate_state_machine", "render_gif", "undo"
  ];
  for (const name of required) {
    if (!available.has(name)) throw new Error(`OpenBone MCP is missing required tool: ${name}`);
  }

  const absolutePath = resolve(projectPath);
  await call(client, "open_project", { path: absolutePath });
  const [animationsText, stateMachinesText, baselineValidation] = await Promise.all([
    call(client, "get_document", { section: "animations" }),
    call(client, "get_document", { section: "stateMachines" }),
    call(client, "validate", { hints: false })
  ]);
  ensureNoValidationIssues(baselineValidation);

  const animations = parseJson(animationsText, "animations");
  const existingMachines = parseJson(stateMachinesText, "state machines");
  const matching = matchPlanToAnimations(plan, animations, options.mapping ?? {});
  if (!matching.readyForExecution) {
    const details = matching.unmatched.map(item => `${item.beatId}: ${item.reason}`).join("; ");
    throw new Error(`Scenario is not ready for execution. ${details || matching.limitations.join(" ")}`);
  }
  if (plan.duration <= 0 || plan.duration > 20) {
    throw new Error("The first sequence executor supports complete preview renders up to 20 seconds. Longer scenes need the segmented-render milestone.");
  }

  const clipByName = new Map(animations.map(animation => [animation.name, animation]));
  for (const match of matching.matches) {
    if (!(match.animationDuration > 0)) {
      throw new Error(`Animation "${match.animationName}" has no measurable duration; cannot safely time this beat.`);
    }
  }

  const baseName = options.name ?? `${safeName(plan.title)}_sequence`;
  let machineName = baseName;
  let suffix = 2;
  while (existingMachines.some(machine => machine.name === machineName)) {
    machineName = `${baseName}_${suffix++}`;
  }
  const layerName = "Scenario";
  let mutationCount = 0;

  try {
    const created = parseJson(await call(client, "create_state_machine", {
      name: machineName,
      layerName
    }), "create_state_machine");
    mutationCount += 1;

    const flatBeats = plan.scenes.flatMap(scene => scene.beats);
    const matchesByBeat = new Map(matching.matches.map(match => [match.beatId, match]));
    const stateNames = flatBeats.map((beat, index) => `beat_${String(index + 1).padStart(3, "0")}`);
    let nextState = undefined;

    for (let index = flatBeats.length - 1; index >= 0; index -= 1) {
      const beat = flatBeats[index];
      const match = matchesByBeat.get(beat.id);
      const animation = clipByName.get(match.animationName);
      const animationDuration = match.animationDuration;
      const speed = animationDuration / beat.duration;
      const args = {
        stateMachine: machineName,
        layer: layerName,
        name: stateNames[index],
        type: "animation",
        animation: match.animationName,
        loop: false,
        speed,
        entry: index === 0,
        ...(nextState ? { onComplete: nextState } : {})
      };
      await call(client, "add_state", args);
      mutationCount += 1;
      nextState = stateNames[index];
    }

    const validation = await call(client, "validate", { hints: false });
    ensureNoValidationIssues(validation);

    const fps = Math.min(30, Math.max(12, plan.fps));
    const frameCount = Math.max(1, Math.ceil(plan.duration * fps));
    const steps = Array.from({ length: frameCount }, () => ({ advance: 1 / fps }));
    const simulationLog = await call(client, "simulate_state_machine", {
      stateMachine: machineName,
      steps
    });

    const previewPath = options.previewPath
      ? resolve(options.previewPath)
      : `${absolutePath}.scenario-${randomUUID()}.gif`;
    const preview = await call(client, "render_gif", {
      stateMachine: machineName,
      duration: plan.duration,
      fps,
      scale: 0.5,
      showBones: false,
      out: previewPath
    });

    return {
      status: "preview-rendered",
      projectPath: absolutePath,
      stateMachine: machineName,
      layer: created.layer ?? layerName,
      statesCreated: flatBeats.length,
      duration: plan.duration,
      fps,
      previewPath,
      previewResult: preview,
      simulationLog,
      matching
    };
  } catch (error) {
    const rollbackErrors = [];
    for (let index = 0; index < mutationCount; index += 1) {
      try {
        await call(client, "undo");
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
        break;
      }
    }
    const rollbackNote = rollbackErrors.length
      ? ` Rollback was incomplete: ${rollbackErrors.join("; ")}`
      : mutationCount ? " Newly added state-machine edits were rolled back." : " No edits had been made.";
    throw new Error(`${error.message}${rollbackNote}`);
  }
}

export async function buildSequenceOnProject(projectPath, plan, options = {}) {
  const client = await connectOpenBone(options.connection ?? {});
  try {
    return await buildSequenceWithClient(client, projectPath, plan, options);
  } finally {
    await client.close().catch(() => {});
  }
}
