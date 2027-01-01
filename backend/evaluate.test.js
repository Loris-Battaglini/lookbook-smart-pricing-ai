import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const tempDir = await fs.mkdtemp(
  path.join(os.tmpdir(), "lookbook-evaluate-test-"),
);
const storePath = path.join(tempDir, "conversations.json");
process.env.CONVERSATIONS_FILE = storePath;
process.env.MOCK_LLM = "true";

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

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function postEvaluate(payload, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    Origin: "http://allowed.test",
    ...options.headers,
  };
  const response = await fetch(`${baseUrl}/api/evaluate`, {
    method: "POST",
    headers,
    body: options.rawBody ?? JSON.stringify(payload),
  });
  const text = await response.text();
  let data;

  try {
    data = JSON.parse(text);
  } catch {
    assert.fail(`La risposta dovrebbe essere JSON: ${text}`);
  }

  return { status: response.status, data };
}

function assertValidEvaluation(data) {
  assert.equal(typeof data.conversationId, "string");
  assert.equal(typeof data.suggested_price, "number");
  assert.equal(typeof data.range?.min, "number");
  assert.equal(typeof data.range?.max, "number");
  assert.ok(data.range.min <= data.suggested_price);
  assert.ok(data.suggested_price <= data.range.max);
  assert.equal(typeof data.motivation, "string");
  assert.ok(Array.isArray(data.selling_tips));
  assert.ok(Array.isArray(data.messages));
}

test("POST /api/evaluate valuta un capo solo testo", async () => {
  const { status, data } = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    notes: "Denim chiaro, nessuna macchia.",
  });

  assert.equal(status, 200);
  assertValidEvaluation(data);
  assert.equal(data.messages.length, 2);
  assert.equal(data.messages[0].content.hasImage, false);
});

test("POST /api/evaluate valuta un capo con immagine", async () => {
  const { status, data } = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    notes: "Denim chiaro.",
    mimeType: "image/png",
    imageBase64: SAMPLE_PNG_BASE64,
  });

  assert.equal(status, 200);
  assertValidEvaluation(data);
  assert.equal(data.messages.length, 2);
  assert.equal(data.messages[0].content.hasImage, true);
});

test("follow-up mantiene conversationId e aggiunge la cronologia", async () => {
  const first = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    notes: "Denim chiaro.",
    mimeType: "image/png",
    imageBase64: SAMPLE_PNG_BASE64,
  });
  assert.equal(first.status, 200);

  const second = await postEvaluate({
    conversationId: first.data.conversationId,
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    notes: "Aggiunta foto etichetta interna.",
  });

  assert.equal(second.status, 200);
  assert.equal(second.data.conversationId, first.data.conversationId);
  assert.equal(second.data.messages.length, 4);
  assert.equal(second.data.messages[0].content.hasImage, true);
  assert.equal(second.data.messages[2].content.hasImage, false);

  const store = JSON.parse(await fs.readFile(storePath, "utf-8"));
  assert.equal(store[first.data.conversationId].messages.length, 4);
});

test("payload vuoto o non valido restituisce sempre JSON strutturato", async () => {
  const empty = await postEvaluate(undefined, {
    rawBody: undefined,
    headers: { "Content-Type": undefined },
  });
  assert.equal(empty.status, 400);
  assert.equal(typeof empty.data.error, "string");

  const missingFields = await postEvaluate({
    category: "Giacca",
  });
  assert.equal(missingFields.status, 400);
  assert.equal(typeof missingFields.data.error, "string");

  const malformed = await postEvaluate(undefined, {
    rawBody: "{",
    headers: { "Content-Type": "application/json" },
  });
  assert.equal(malformed.status, 400);
  assert.equal(typeof malformed.data.error, "string");
});

test("backend valida i tipi, le lunghezze e l'enum dei campi", async () => {
  const validPayload = {
    category: "Categoria personalizzata".padEnd(80, "x"),
    brand: "Brand personalizzato".padEnd(100, "x"),
    condition: "nuovo",
    notes: "n".repeat(1000),
  };
  const atLimits = await postEvaluate(validPayload);
  assert.equal(atLimits.status, 200);

  const invalidPayloads = [
    { category: 42 },
    { category: " ".repeat(81) },
    { category: "x".repeat(81) },
    { brand: null },
    { brand: "x".repeat(101) },
    { condition: "ottimo" },
    { condition: 1 },
    { notes: 42 },
    { notes: "x".repeat(1001) },
  ];

  for (const invalidFields of invalidPayloads) {
    const { status, data } = await postEvaluate({
      category: "Giacca",
      brand: "Levi's",
      condition: "buono",
      notes: "",
      ...invalidFields,
    });

    assert.equal(status, 400, JSON.stringify(invalidFields));
    assert.equal(typeof data.error, "string");
  }
});

test("backend accetta categoria e brand personalizzati entro i limiti", async () => {
  const { status } = await postEvaluate({
    category: "Maglia fatta a mano",
    brand: "Atelier locale",
    condition: "buono",
  });

  assert.equal(status, 200);
});
