import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const BASE_EVALUATION_PAYLOAD = Object.freeze({
  category: "Giacca",
  brand: "Levi's",
  condition: "buono",
});

export function evaluationPayload(overrides = {}) {
  return { ...BASE_EVALUATION_PAYLOAD, ...overrides };
}

export function createTestAuthMiddleware(users, { attachUserId = true } = {}) {
  const userIdsByToken = new Map(Object.entries(users));

  return (req, res, next) => {
    const token = req.get("authorization")?.replace(/^Bearer\s+/i, "");
    const userId = userIdsByToken.get(token);
    if (!userId) {
      return res.status(401).json({ error: "Autenticazione richiesta." });
    }
    if (attachUserId) {
      req.authenticatedUserId = userId;
    }
    return next();
  };
}

export function createMockSupabaseAuthFetch({
  supabaseUrl,
  anonKey,
  users,
}) {
  const userIdsByToken = new Map(Object.entries(users));
  const authUrl = `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/user`;

  return async (url, options) => {
    assert.equal(url, authUrl);
    assert.equal(options.headers.apikey, anonKey);
    const token = options.headers.Authorization.replace(/^Bearer\s+/i, "");
    const userId = userIdsByToken.get(token);

    return userId
      ? { ok: true, status: 200, json: async () => ({ id: userId }) }
      : { ok: false, status: 401, json: async () => ({}) };
  };
}

export async function createTestStore(prefix) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const filePath = path.join(directory, "conversations.json");
  process.env.CONVERSATIONS_FILE = filePath;

  return {
    filePath,
    cleanup: () => fs.rm(directory, { recursive: true, force: true }),
  };
}

export function startTestServer(app) {
  const server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Il server di test non ha un indirizzo TCP.");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export function postJson(url, payload, options = {}) {
  const {
    token,
    origin,
    headers = {},
    body = JSON.stringify(payload),
  } = options;

  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { Origin: origin } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body,
  });
}

export async function withEnvironment(overrides, callback) {
  const previousValues = new Map(
    Object.keys(overrides).map((name) => [name, process.env[name]]),
  );

  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }

  try {
    return await callback();
  } finally {
    for (const [name, value] of previousValues) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
}

export async function withQuotaTestApp(
  {
    createApp,
    authenticate,
    rateLimitPerMinute,
    dailyQuotaPerIp,
    environment = {},
  },
  callback,
) {
  return withEnvironment(
    { MOCK_LLM: "false", OPENAI_API_KEY: undefined, ...environment },
    async () => {
      const app = createApp({
        corsOrigin: "http://allowed.test",
        ...(rateLimitPerMinute === undefined
          ? {}
          : { rateLimitPerMinute }),
        ...(dailyQuotaPerIp === undefined ? {} : { dailyQuotaPerIp }),
        authenticate,
      });
      const server = startTestServer(app);
      const post = (ip, token = "test-user-token") =>
        postJson(
          `${server.url}/api/evaluate`,
          evaluationPayload(),
          {
            token,
            headers: ip ? { "X-Forwarded-For": ip } : {},
          },
        );

      try {
        return await callback({ url: server.url, post });
      } finally {
        await server.close();
      }
    },
  );
}

export function assertErrorResult(result, expectedStatus, message) {
  assert.equal(result.status, expectedStatus, message);
  assert.equal(typeof result.data.error, "string");
  return result.data;
}

export async function assertJsonErrorResponse(response, expectedStatus) {
  return assertErrorResult(
    { status: response.status, data: await response.json() },
    expectedStatus,
  );
}

export async function withMockOpenAIResponses(outputs, callback) {
  const previousFetch = globalThis.fetch;
  let outputIndex = 0;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        { message: { content: outputs[outputIndex++] } },
      ],
    }),
  });

  try {
    return await callback();
  } finally {
    globalThis.fetch = previousFetch;
  }
}
