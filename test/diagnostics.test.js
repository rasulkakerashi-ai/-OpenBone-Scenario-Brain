import test from "node:test";
import assert from "node:assert/strict";
import { createRingLogger } from "../web/diagnostics.js";
test("ring logger keeps only the newest entries",()=>{const log=createRingLogger(2);log.add("info","one");log.add("warn","two");log.add("error","three");assert.deepEqual(log.list().map(x=>x.message),["two","three"]);});
test("ring logger supports incremental reads and clear",()=>{const log=createRingLogger(4);log.add("info","first");const cursor=log.list()[0].id;log.add("success","second");assert.deepEqual(log.list(cursor).map(x=>x.message),["second"]);log.clear();assert.equal(log.size,0);});
