#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { parseScenario } from "./scenario-parser.js";
import { compileScenario } from "./planner.js";
import { inspectOpenBoneProject } from "./openbone-client.js";

function usage() {
  console.log("Usage:");
  console.log("  node src/cli.js <scenario.txt> [--out plan.json] [--fps 24]");
  console.log("  node src/cli.js inspect <project.obone>");
}

async function main(argv) {
  if (argv[0] === "inspect") {
    if (!argv[1]) throw new Error("Usage: node src/cli.js inspect <project.obone>");
    const report = await inspectOpenBoneProject(argv[1]);
    console.log(JSON.stringify(report, null, 2));
    return 0;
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
