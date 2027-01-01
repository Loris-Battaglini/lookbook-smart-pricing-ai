import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { evaluateGarmentPricing } from "./src/services/llmService.js";
import { createSupabaseAuthMiddleware } from "./src/supabaseAuth.js";
import {
  assertErrorResult,
  assertJsonErrorResponse,
  createMockSupabaseAuthFetch,
  createTestAuthMiddleware,
  createTestStore,
  evaluationPayload,
  postJson,
  startTestServer,
  withEnvironment,
  withMockOpenAIResponses,
} from "./testSupport.js";

const testStore = await createTestStore("lookbook-evaluate-test-");
const storePath = testStore.filePath;
process.env.MOCK_LLM = "true";

const authenticateTestUser = createTestAuthMiddleware({
  "test-user-token": "test-user",
  "other-user-token": "other-user",
});

const { createApp } = await import("./src/server.js");
const app = createApp({
  corsOrigin: "http://allowed.test",
  authenticate: authenticateTestUser,
});
const server = startTestServer(app);
const baseUrl = server.url;

test.after(async () => {
  await server.close();
  await testStore.cleanup();
});

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function postEvaluate(payload, options = {}) {
  const response = await postJson(
    options.url ?? `${baseUrl}/api/evaluate`,
    payload,
    {
      token: options.token ?? "test-user-token",
      origin: "http://allowed.test",
      headers: options.headers,
      body: options.rawBody ?? JSON.stringify(payload),
    },
  );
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
  const { status, data } = await postEvaluate(
    evaluationPayload({ notes: "Denim chiaro, nessuna macchia." }),
  );

  assert.equal(status, 200);
  assertValidEvaluation(data);
  assert.equal(data.messages.length, 2);
  assert.equal(data.messages[0].content.hasImage, false);
});

test("POST /api/evaluate valuta un capo con immagine", async () => {
  const { status, data } = await postEvaluate(
    evaluationPayload({
      notes: "Denim chiaro.",
      mimeType: "image/png",
      imageBase64: SAMPLE_PNG_BASE64,
    }),
  );

  assert.equal(status, 200);
  assertValidEvaluation(data);
  assert.equal(data.messages.length, 2);
  assert.equal(data.messages[0].content.hasImage, true);
});

test("backend rifiuta MIME non supportati o non corrispondenti ai byte", async () => {
  const unsupportedMime = await postEvaluate(
    evaluationPayload({
      mimeType: "image/bmp",
      imageBase64: SAMPLE_PNG_BASE64,
    }),
  );
  assert.equal(unsupportedMime.status, 415);

  const mismatchedMime = await postEvaluate(
    evaluationPayload({
      mimeType: "image/jpeg",
      imageBase64: SAMPLE_PNG_BASE64,
    }),
  );
  assert.equal(mismatchedMime.status, 415);

  const incompletePair = await postEvaluate(
    evaluationPayload({ imageBase64: SAMPLE_PNG_BASE64 }),
  );
  assert.equal(incompletePair.status, 400);
});

test("backend rifiuta immagini oltre 5 MiB inviate direttamente all'API", async () => {
  const oversizedBase64 = Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64");
  const { status, data } = await postEvaluate(
    evaluationPayload({
      mimeType: "image/png",
      imageBase64: oversizedBase64,
    }),
  );

  assert.equal(status, 413);
  assert.match(data.error, /5 MiB/);
});

test("una richiesta immagine oltre il limite JSON restituisce 413", async () => {
  const limitedApp = createApp({
    corsOrigin: "http://allowed.test",
    maxBodySize: "1kb",
  });
  const limitedServer = startTestServer(limitedApp);

  try {
    const response = await postJson(
      `${limitedServer.url}/api/evaluate`,
      evaluationPayload({
        mimeType: "image/png",
        imageBase64: "A".repeat(2048),
      }),
      { origin: "http://allowed.test" },
    );
    await assertJsonErrorResponse(response, 413);
  } finally {
    await limitedServer.close();
  }
});

test("follow-up mantiene conversationId e aggiunge la cronologia", async () => {
  const first = await postEvaluate(
    evaluationPayload({
      notes: "Denim chiaro.",
      mimeType: "image/png",
      imageBase64: SAMPLE_PNG_BASE64,
    }),
  );
  assert.equal(first.status, 200);

  const second = await postEvaluate(
    evaluationPayload({
      conversationId: first.data.conversationId,
      notes: "Aggiunta foto etichetta interna.",
    }),
  );

  assert.equal(second.status, 200);
  assert.equal(second.data.conversationId, first.data.conversationId);
  assert.equal(second.data.messages.length, 4);
  assert.equal(second.data.messages[0].content.hasImage, true);
  assert.equal(second.data.messages[2].content.hasImage, false);

  const store = JSON.parse(await fs.readFile(storePath, "utf-8"));
  assert.equal(store[first.data.conversationId].messages.length, 4);
});

test("una conversazione è accessibile solo all'utente Supabase proprietario", async () => {
  const supabaseUrl = "https://project.example.supabase.co";
  const anonKey = "test-anon-key";
  const authMiddleware = createSupabaseAuthMiddleware({
    supabaseUrl,
    anonKey,
    fetchImpl: createMockSupabaseAuthFetch({
      supabaseUrl,
      anonKey,
      users: {
        "user-a-token": "supabase-user-a",
        "user-b-token": "supabase-user-b",
      },
    }),
  });
  const ownerApp = createApp({
    corsOrigin: "http://allowed.test",
    authenticate: authMiddleware,
  });
  const ownerServer = startTestServer(ownerApp);
  const ownerUrl = `${ownerServer.url}/api/evaluate`;

  try {
    const invalidToken = await postEvaluate(
      evaluationPayload(),
      { url: ownerUrl, token: "expired-token" },
    );
    assert.equal(invalidToken.status, 401);

    const first = await postEvaluate(
      evaluationPayload(),
      { url: ownerUrl, token: "user-a-token" },
    );
    assert.equal(first.status, 200);
    assert.equal(Object.hasOwn(first.data, "ownerId"), false);

    const foreignAccess = await postEvaluate(
      evaluationPayload({
        conversationId: first.data.conversationId,
        userId: "supabase-user-a",
      }),
      { url: ownerUrl, token: "user-b-token" },
    );
    assert.equal(foreignAccess.status, 404);

    const ownerFollowUp = await postEvaluate(
      evaluationPayload({
        conversationId: first.data.conversationId,
      }),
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
            ...evaluationPayload({ notes: "" }),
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
      evaluationPayload({
        conversationId: interruptedTestId,
        ownerId: "supabase-user-a",
      }),
      { url: ownerUrl, token: "user-b-token" },
    );
    assert.equal(fixedIdForeignAccess.status, 404);

    const storeAfterForeignAccess = JSON.parse(
      await fs.readFile(storePath, "utf-8"),
    );
    assert.equal(storeAfterForeignAccess[interruptedTestId].messages.length, 2);

    const fixedIdOwnerFollowUp = await postEvaluate(
      evaluationPayload({
        conversationId: interruptedTestId,
      }),
      { url: ownerUrl, token: "user-a-token" },
    );
    assert.equal(fixedIdOwnerFollowUp.status, 200);
    assert.equal(fixedIdOwnerFollowUp.data.messages.length, 4);
  } finally {
    await ownerServer.close();
  }
});

test("payload vuoto o non valido restituisce sempre JSON strutturato", async () => {
  const empty = await postEvaluate(undefined, {
    rawBody: undefined,
    headers: { "Content-Type": undefined },
  });
  assertErrorResult(empty, 400);

  const missingFields = await postEvaluate({
    category: "Giacca",
  });
  assertErrorResult(missingFields, 400);

  const malformed = await postEvaluate(undefined, {
    rawBody: "{",
    headers: { "Content-Type": "application/json" },
  });
  assertErrorResult(malformed, 400);
});

test("backend valida i tipi, le lunghezze e l'enum dei campi", async () => {
  const validPayload = evaluationPayload({
    category: "Categoria personalizzata".padEnd(80, "x"),
    brand: "Brand personalizzato".padEnd(100, "x"),
    condition: "nuovo",
    notes: "n".repeat(1000),
  });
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
    const result = await postEvaluate(
      evaluationPayload({ notes: "", ...invalidFields }),
    );
    assertErrorResult(result, 400, JSON.stringify(invalidFields));
  }
});

test("backend accetta categoria e brand personalizzati entro i limiti", async () => {
  const { status } = await postEvaluate(
    evaluationPayload({
      category: "Maglia fatta a mano",
      brand: "Atelier locale",
    }),
  );

  assert.equal(status, 200);
});

test("validazione prezzi rifiuta valori non finiti, non positivi o fuori intervallo", async () => {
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

  await withEnvironment(
    { MOCK_LLM: "false", OPENAI_API_KEY: "test-only-key" },
    () =>
      withMockOpenAIResponses(modelOutputs, async () => {
        const input = evaluationPayload();
        const valid = await evaluateGarmentPricing(input);
        assert.equal(valid.suggested_price, 10);

        for (const invalidOutput of modelOutputs.slice(1)) {
          await assert.rejects(
            evaluateGarmentPricing(input),
            (error) => error.status === 502,
          );
        }
      }),
  );
});
