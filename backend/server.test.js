import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const tempDir = await fs.mkdtemp(
  path.join(os.tmpdir(), "lookbook-server-test-"),
);
process.env.CONVERSATIONS_FILE = path.join(tempDir, "conversations.json");
process.env.MOCK_LLM = "true";
const originalApiKey = process.env.OPENAI_API_KEY;

const { createApp } = await import("./src/server.js");
const app = createApp({ corsOrigin: "http://allowed.test" });
const server = app.listen(0);
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}`;

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await fs.rm(tempDir, { recursive: true, force: true });
});

async function postEvaluate(origin) {
  return fetch(`${baseUrl}/api/evaluate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
    },
    body: JSON.stringify({
      category: "Giacca",
      brand: "Levi's",
      condition: "buono",
      notes: "Denim chiaro.",
    }),
  });
}

test("CORS allowlist accepts allowed origin and disables X-Powered-By", async () => {
  const response = await postEvaluate("http://allowed.test");

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-Allow-origin"), "http://allowed.test");
  assert.equal(response.headers.get("x-powered-by"), null);
});

test("CORS allowlist rejects disallowed origin cleanly without crashing", async () => {
  const rejected = await postEvaluate("http://disallowed.test");

  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get("access-control-Allow-origin"), null);
  assert.equal(typeof (await rejected.json()).error, "string");

  const allowedAfterRejection = await postEvaluate("http://allowed.test");
  assert.equal(allowedAfterRejection.status, 200);
});

test("missing OpenAI key returns structured 503 JSON", async () => {
  process.env.MOCK_LLM = "false";
  delete process.env.OPENAI_API_KEY;

  try {
    const response = await postEvaluate("http://allowed.test");
    assert.equal(response.status, 503);
    assert.equal(typeof (await response.json()).error, "string");
  } finally {
    process.env.MOCK_LLM = "true";
    if (originalApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalApiKey;
    }
  }
});
