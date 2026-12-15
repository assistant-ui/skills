#!/usr/bin/env node
// Run from a checkout containing the Codex marketplace. No plugin install required.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const marketplacePath = join(root, ".agents/plugins/marketplace.json");
assert.ok(existsSync(marketplacePath), "Missing Codex marketplace manifest");
const skills = join(root, "assistant-ui/skills");
const expected = readdirSync(skills)
  .filter((dir) => existsSync(join(skills, dir, "SKILL.md")))
  .map((dir) => `assistant-ui:${dir}`)
  .sort();
assert.ok(expected.length, "No local skills found");

const server = spawn("codex", ["app-server"], { stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
const timeout = setTimeout(() => server.kill(), 30000);

async function request(id, method, params) {
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  for (;;) {
    const { value, done } = await lines.next();
    assert.ok(!done, `Codex stopped before responding to ${method}`);
    const response = JSON.parse(value);
    if (response.id !== id) continue;
    if (response.error) throw new Error(response.error.message);
    return response.result;
  }
}

try {
  await request(1, "initialize", {
    clientInfo: { name: "check-assistant-ui", version: "1.0.0" },
  });
  server.stdin.write('{"jsonrpc":"2.0","method":"initialized"}\n');
  const { plugin } = await request(2, "plugin/read", {
    marketplacePath,
    pluginName: "assistant-ui",
  });
  assert.deepEqual(plugin.skills.map((skill) => skill.name).sort(), expected);
  console.log(`Codex discovered all ${expected.length} assistant-ui skills.`);
} finally {
  clearTimeout(timeout);
  server.kill();
}
