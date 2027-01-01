import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { evaluateGarmentPricing } from "./src/services/llmService.js";
import { createSupabaseAuthMiddleware } from "./src/supabaseAuth.js";

const tempDir = await fs.mkdtemp(
  path.join(os.tmpdir(), "lookbook-evaluate-test-"),
);
const storePath = path.join(tempDir, "conversations.json");
process.env.CONVERSATIONS_FILE = storePath;
process.env.MOCK_LLM = "true";

const testUsers = new Map([
  ["test-user-token", "test-user"],
  ["other-user-token", "other-user"],
]);

function authenticateTestUser(req, res, next) {
  const token = req.get("authorization")?.replace(/^Bearer\s+/i, "");
  const userId = testUsers.get(token);
  if (!userId) {
    return res.status(401).json({ error: "Autenticazione richiesta." });
  }
  req.authenticatedUserId = userId;
  return next();
}

const { createApp } = await import("./src/server.js");
const app = createApp({
  corsOrigin: "http://allowed.test",
  authenticate: authenticateTestUser,
});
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
  const url = options.url ?? `${baseUrl}/api/evaluate`;
  const token = options.token ?? "test-user-token";
  const headers = {
    "Content-Type": "application/json",
    Origin: "http://allowed.test",
    Authorization: `Bearer ${token}`,
    ...options.headers,
  };
  const response = await fetch(url, {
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

test("backend rifiuta MIME non supportati o non corrispondenti ai byte", async () => {
  const unsupportedMime = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    mimeType: "image/bmp",
    imageBase64: SAMPLE_PNG_BASE64,
  });
  assert.equal(unsupportedMime.status, 415);

  const mismatchedMime = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    mimeType: "image/jpeg",
    imageBase64: SAMPLE_PNG_BASE64,
  });
  assert.equal(mismatchedMime.status, 415);

  const incompletePair = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    imageBase64: SAMPLE_PNG_BASE64,
  });
  assert.equal(incompletePair.status, 400);
});

test("backend rifiuta immagini oltre 5 MiB inviate direttamente all'API", async () => {
  const oversizedBase64 = Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64");
  const { status, data } = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    mimeType: "image/png",
    imageBase64: oversizedBase64,
  });

  assert.equal(status, 413);
  assert.match(data.error, /5 MiB/);
});

test("una richiesta immagine oltre il limite JSON restituisce 413", async () => {
  const limitedApp = createApp({
    corsOrigin: "http://allowed.test",
    maxBodySize: "1kb",
  });
  const limitedServer = limitedApp.listen(0);
  const limitedAddress = limitedServer.address();
  const limitedUrl = `http://127.0.0.1:${limitedAddress.port}`;

  try {
    const response = await fetch(`${limitedUrl}/api/evaluate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://allowed.test",
      },
      body: JSON.stringify({
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
        mimeType: "image/png",
        imageBase64: "A".repeat(2048),
      }),
    });

    assert.equal(response.status, 413);
    assert.equal(typeof (await response.json()).error, "string");
  } finally {
    await new Promise((resolve, reject) => {
      limitedServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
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

test("una conversazione è accessibile solo all'utente Supabase proprietario", async () => {
  const authMiddleware = createSupabaseAuthMiddleware({
    supabaseUrl: "https://project.example.supabase.co",
    anonKey: "test-anon-key",
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://project.example.supabase.co/auth/v1/user");
      assert.equal(options.headers.apikey, "test-anon-key");
      const token = options.headers.Authorization.replace(/^Bearer\s+/i, "");
      const userId =
        token === "user-a-token"
          ? "supabase-user-a"
          : token === "user-b-token"
            ? "supabase-user-b"
            : null;

      return userId
        ? { ok: true, status: 200, json: async () => ({ id: userId }) }
        : { ok: false, status: 401, json: async () => ({}) };
    },
  });
  const ownerApp = createApp({
    corsOrigin: "http://allowed.test",
    authenticate: authMiddleware,
  });
  const ownerServer = ownerApp.listen(0);
  const ownerAddress = ownerServer.address();
  const ownerUrl = `http://127.0.0.1:${ownerAddress.port}/api/evaluate`;

  try {
    const invalidToken = await postEvaluate(
      {
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
      },
      { url: ownerUrl, token: "expired-token" },
    );
    assert.equal(invalidToken.status, 401);

    const first = await postEvaluate(
      {
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
      },
      { url: ownerUrl, token: "user-a-token" },
    );
    assert.equal(first.status, 200);
    assert.equal(Object.hasOwn(first.data, "ownerId"), false);

    const foreignAccess = await postEvaluate(
      {
        conversationId: first.data.conversationId,
        userId: "supabase-user-a",
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
      },
      { url: ownerUrl, token: "user-b-token" },
    );
    assert.equal(foreignAccess.status, 404);

    const ownerFollowUp = await postEvaluate(
      {
        conversationId: first.data.conversationId,
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
      },
      { url: ownerUrl, token: "user-a-token" },
    );
    assert.equal(ownerFollowUp.status, 200);
    assert.equal(ownerFollowUp.data.messages.length, 4);

    const store = JSON.parse(await fs.readFile(storePath, "utf-8"));
    assert.equal(store[first.data.conversationId].ownerId, "supabase-user-a");

    const interruptedTestId = "11111111-1111-4111-8111-111111111111";
    store[interruptedTestId] = {
      id: interruptedTestId,
      ownerId: "supabase-user-a",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [
        {
          role: "user",
          timestamp: new Date().toISOString(),
          content: {
            category: "Giacca",
            brand: "Levi's",
            condition: "buono",
            notes: "",
            hasImage: false,
          },
        },
        {
          role: "assistant",
          timestamp: new Date().toISOString(),
          content: { suggested_price: 65 },
        },
      ],
    };
    await fs.writeFile(storePath, JSON.stringify(store, null, 2), "utf-8");

    const fixedIdForeignAccess = await postEvaluate(
      {
        conversationId: interruptedTestId,
        ownerId: "supabase-user-a",
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
      },
      { url: ownerUrl, token: "user-b-token" },
    );
    assert.equal(fixedIdForeignAccess.status, 404);

    const storeAfterForeignAccess = JSON.parse(
      await fs.readFile(storePath, "utf-8"),
    );
    assert.equal(storeAfterForeignAccess[interruptedTestId].messages.length, 2);

    const fixedIdOwnerFollowUp = await postEvaluate(
      {
        conversationId: interruptedTestId,
        category: "Giacca",
        brand: "Levi's",
        condition: "buono",
      },
      { url: ownerUrl, token: "user-a-token" },
    );
    assert.equal(fixedIdOwnerFollowUp.status, 200);
    assert.equal(fixedIdOwnerFollowUp.data.messages.length, 4);
  } finally {
    await new Promise((resolve, reject) => {
      ownerServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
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

test("validazione prezzi rifiuta valori non finiti, non positivi o fuori intervallo", async () => {
  const previousMockLlm = process.env.MOCK_LLM;
  const previousApiKey = process.env.OPENAI_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.MOCK_LLM = "false";
  process.env.OPENAI_API_KEY = "test-only-key";

  const modelOutputs = [
    JSON.stringify({
      suggested_price: 10,
      range: { min: 5, max: 15 },
      motivation: "Prezzo valido.",
      selling_tips: ["Foto nitide."],
    }),
    '{"suggested_price":1e999,"range":{"min":5,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":1e999,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":5,"max":1e999},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":0,"range":{"min":1,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":-1,"range":{"min":1,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":0,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":-1,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":1,"max":0},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":1,"max":-1},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":10,"range":{"min":11,"max":15},"motivation":"Test","selling_tips":[]}',
    '{"suggested_price":16,"range":{"min":1,"max":15},"motivation":"Test","selling_tips":[]}',
  ];
  let outputIndex = 0;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        { message: { content: modelOutputs[outputIndex++] } },
      ],
    }),
  });

  try {
    const input = {
      category: "Giacca",
      brand: "Levi's",
      condition: "buono",
    };
    const valid = await evaluateGarmentPricing(input);
    assert.equal(valid.suggested_price, 10);

    for (const invalidOutput of modelOutputs.slice(1)) {
      await assert.rejects(
        evaluateGarmentPricing(input),
        (error) => error.status === 502,
      );
    }
  } finally {
    globalThis.fetch = previousFetch;
    if (previousMockLlm === undefined) {
      delete process.env.MOCK_LLM;
    } else {
      process.env.MOCK_LLM = previousMockLlm;
    }
    if (previousApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = previousApiKey;
    }
  }
});
