import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const BASE_URL = process.env.API_URL || "http://localhost:3001";
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function postEvaluate(payload) {
  const res = await fetch(`${BASE_URL}/api/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  return { status: res.status, data };
}

test("POST /api/evaluate restituisce 400 se mancano campi obbligatori", async () => {
  const { status, data } = await postEvaluate({
    category: "Giacca",
    // mancano brand e condition
  });

  assert.equal(status, 400);
  assert.ok(data.error, "Dovrebbe restituire un messaggio di errore");
});

test("POST /api/evaluate valuta il capo, mantiene il conversationId e persiste su JSON", async () => {
  // 1) Primo turno (con immagine base64)
  const first = await postEvaluate({
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    notes: "Denim chiaro, nessuna macchia, taglia M",
    mimeType: "image/png",
    imageBase64: SAMPLE_PNG_BASE64,
  });

  assert.equal(
    first.status,
    200,
    `Atteso 200, ricevuto ${first.status}: ${JSON.stringify(first.data)}`,
  );
  assert.equal(typeof first.data.conversationId, "string");
  assert.equal(typeof first.data.suggested_price, "number");
  assert.equal(typeof first.data.range?.min, "number");
  assert.equal(typeof first.data.range?.max, "number");
  assert.ok(
    first.data.range.min <= first.data.suggested_price &&
      first.data.suggested_price <= first.data.range.max,
    "suggested_price deve essere compreso tra range.min e range.max",
  );
  assert.equal(typeof first.data.motivation, "string");
  assert.ok(Array.isArray(first.data.selling_tips));
  assert.equal(first.data.messages.length, 2);

  const convId = first.data.conversationId;

  // 2) Secondo turno (stessa conversazione, senza immagine)
  const second = await postEvaluate({
    conversationId: convId,
    category: "Giacca",
    brand: "Levi's",
    condition: "buono",
    notes: "Aggiunta foto etichetta interna, voglio venderla in fretta",
  });

  assert.equal(second.status, 200);
  assert.equal(second.data.conversationId, convId);
  assert.equal(second.data.messages.length, 4);

  // 3) Verifica persistenza in data/conversations.json
  const storePath = path.resolve("data/conversations.json");
  const raw = await fs.readFile(storePath, "utf-8");
  const store = JSON.parse(raw);
  const conv = store[convId];

  assert.ok(
    conv,
    "La conversazione deve essere presente in data/conversations.json",
  );
  assert.equal(conv.messages.length, 4);
  assert.equal(conv.messages[0].content.hasImage, true);
  assert.equal(conv.messages[2].content.hasImage, false);
});
