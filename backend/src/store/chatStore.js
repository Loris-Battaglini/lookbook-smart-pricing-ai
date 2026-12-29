import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const DATA_FILE = path.resolve(
  process.env.CONVERSATIONS_FILE || "data/conversations.json",
);

async function readAll() {
  try {
    const raw = (await fs.readFile(DATA_FILE, "utf-8")).trim();
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw err;
  }
}

async function writeAll(store) {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2), "utf-8");
}

export async function appendTurn({
  conversationId,
  userPayload,
  assistantResponse,
}) {
  const store = await readAll();
  const id = conversationId || crypto.randomUUID();

  if (!store[id]) {
    store[id] = {
      id,
      createdAt: new Date().toISOString(),
      messages: [],
    };
  }

  store[id].messages.push(
    {
      role: "user",
      timestamp: new Date().toISOString(),
      content: {
        category: userPayload.category,
        brand: userPayload.brand,
        condition: userPayload.condition,
        notes: userPayload.notes || "",
        hasImage: Boolean(userPayload.imageBase64),
      },
    },
    {
      role: "assistant",
      timestamp: new Date().toISOString(),
      content: assistantResponse,
    },
  );

  store[id].updatedAt = new Date().toISOString();
  await writeAll(store);
  return store[id];
}

export async function getConversation(id) {
  const store = await readAll();
  return store[id] || null;
}
