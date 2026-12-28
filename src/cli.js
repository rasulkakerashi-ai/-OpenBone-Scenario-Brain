#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { parseScenario } from "./scenario-parser.js";
import { compileScenario } from "./planner.js";
import { inspectOpenBoneProject } from "./openbone-client.js";
import { matchPlanToAnimations } from "./action-matcher.js";

function usage() {
  console.log("Usage:");
  console.log("  node src/cli.js <scenario.txt> [--out plan.json] [--fps 24]");
  console.log("  node src/cli.js inspect <project.obone>");
  console.log("  node src/cli.js prepare <scenario.txt> --project <project.obone> [--map mapping.json] [--out prepared.json]");
}

async function main(argv) {
  if (argv[0] === "inspect") {
    if (!argv[1]) throw new Error("Usage: node src/cli.js inspect <project.obone>");
    const report = await inspectOpenBoneProject(argv[1]);
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  if (argv[0] === "prepare") {
    const input = argv[1];
    if (!input) throw new Error("Usage: node src/cli.js prepare <scenario.txt> --project <project.obone>");
    let project;
    let mappingPath;
    let output;
    let fps = 24;
    for (let i = 2; i < argv.length; i += 1) {
      if (argv[i] === "--project" && argv[i + 1]) project = argv[++i];
      else if (argv[i] === "--map" && argv[i + 1]) mappingPath = argv[++i];
      else if (argv[i] === "--out" && argv[i + 1]) output = argv[++i];
      else if (argv[i] === "--fps" && argv[i + 1]) fps = Number(argv[++i]);
      else throw new Error(`Unknown or incomplete option: ${argv[i]}`);
    }
    if (!project) throw new Error("prepare requires --project <project.obone>.");

    const parsed = parseScenario(await readFile(input, "utf8"));
    const plan = compileScenario(parsed, { fps });
    const [projectReport, customMap] = await Promise.all([
      inspectOpenBoneProject(project),
      mappingPath ? readFile(mappingPath, "utf8").then(JSON.parse) : Promise.resolve({})
    ]);
    const matching = matchPlanToAnimations(plan, projectReport.animations, customMap);
    const prepared = {
      status: matching.readyForExecution ? "ready-for-single-rig-execution" : "needs-review",
      plan,
      project: {
        path: projectReport.projectPath,
        summary: projectReport.summary,
        validation: projectReport.validation
      },
      matching
    };
    const target = output ?? join(dirname(input), `${basename(input, extname(input))}.prepared.json`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(prepared, null, 2)}\n`, "utf8");
    console.log(`Preparation: ${prepared.status}`);
    console.log(`Matched ${matching.matches.length} of ${plan.scenes.reduce((n, scene) => n + scene.beats.length, 0)} beats.`);
    console.log(`Report: ${target}`);
    console.log("No OpenBone edits were made.");
    return matching.readyForExecution ? 0 : 1;
  }

  const input = argv[0];
  if (!input || input === "--help" || input === "-h") {
    usage();
    return input ? 0 : 2;
  }

  let output;
  let fps = 24;
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === "--out" && argv[i + 1]) output = argv[++i];
    else if (argv[i] === "--fps" && argv[i + 1]) fps = Number(argv[++i]);
    else throw new Error(`Unknown or incomplete option: ${argv[i]}`);
  }

  const source = await readFile(input, "utf8");
  const parsed = parseScenario(source);
  const plan = compileScenario(parsed, { fps });
  const target = output ?? join(dirname(input), `${basename(input, extname(input))}.plan.json`);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  console.log(`Compiled ${plan.scenes.length} scene(s), ${plan.characters.length} character(s), ${plan.duration}s total.`);
  console.log(`Plan: ${target}`);
  console.log("Note: this is a plan JSON, not a rendered animation.");
  return 0;
}

main(process.argv.slice(2)).then(code => {
  process.exitCode = code;
}).catch(error => {
  console.error(`Scenario error: ${error.message}`);
  process.exitCode = 1;
});
