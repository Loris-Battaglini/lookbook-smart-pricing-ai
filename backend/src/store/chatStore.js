import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const DATA_FILE = path.resolve(
  process.env.CONVERSATIONS_FILE || "data/conversations.json",
);

class ConversationAccessError extends Error {
  constructor() {
    super("Conversazione non trovata.");
    this.status = 404;
    this.publicMessage = "Conversazione non trovata.";
  }
}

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
  ownerId,
  userPayload,
  assistantResponse,
}) {
  if (typeof ownerId !== "string" || ownerId.trim().length === 0) {
    throw new Error("Conversation owner is required.");
  }

  const store = await readAll();
  const id = conversationId || crypto.randomUUID();

  let conversation = store[id];
  if (conversationId) {
    if (!conversation || conversation.ownerId !== ownerId) {
      throw new ConversationAccessError();
    }
  } else {
    conversation = {
      id,
      ownerId,
      createdAt: new Date().toISOString(),
      messages: [],
    };
    store[id] = conversation;
  }

  conversation.messages.push(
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

  conversation.updatedAt = new Date().toISOString();
  await writeAll(store);
  return conversation;
}

export async function getConversation(id, ownerId) {
  const store = await readAll();
  const conversation = store[id] || null;
  return conversation?.ownerId === ownerId ? conversation : null;
}
