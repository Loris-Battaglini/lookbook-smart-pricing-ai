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

function authenticateTestUser(req, res, next) {
  const testUsers = new Map([
    ["Bearer test-user-token", "test-user"],
    ["Bearer test-user-a-token", "test-user-a"],
    ["Bearer test-user-b-token", "test-user-b"],
  ]);
  const userId = testUsers.get(req.get("authorization"));
  if (!userId) {
    return res.status(401).json({ error: "Autenticazione richiesta." });
  }
  req.authenticatedUserId = userId;
  return next();
}

function authenticateTestRequest(req, res, next) {
  if (req.get("authorization") !== "Bearer test-user-token") {
    return res.status(401).json({ error: "Autenticazione richiesta." });
  }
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

async function postEvaluate(origin) {
  return fetch(`${baseUrl}/api/evaluate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Authorization: "Bearer test-user-token",
    },
    body: JSON.stringify({
      category: "Giacca",
      brand: "Levi's",
      condition: "buono",
      notes: "Denim chiaro.",
    }),
  });
}

async function postQuotaEvaluate(url, ip, token = "test-user-token") {
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
  if (ip) {
    headers["X-Forwarded-For"] = ip;
  }

  return fetch(`${url}/api/evaluate`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      category: "Giacca",
      brand: "Levi's",
      condition: "buono",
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

test("evaluate richiede un bearer token", async () => {
  const response = await fetch(`${baseUrl}/api/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      category: "Giacca",
      brand: "Levi's",
      condition: "buono",
    }),
  });

  assert.equal(response.status, 401);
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

test("per-IP minute limit returns 429 with Retry-After", async () => {
  const previousMockLlm = process.env.MOCK_LLM;
  const previousApiKey = process.env.OPENAI_API_KEY;
  process.env.MOCK_LLM = "false";
  delete process.env.OPENAI_API_KEY;
  const quotaApp = createApp({
    corsOrigin: "http://allowed.test",
    rateLimitPerMinute: 1,
    dailyQuotaPerIp: 2,
    authenticate: authenticateTestRequest,
  });
  const quotaServer = quotaApp.listen(0);
  const quotaAddress = quotaServer.address();
  const quotaUrl = `http://127.0.0.1:${quotaAddress.port}`;

  try {
    const request = (ip = "203.0.113.1") =>
      postQuotaEvaluate(quotaUrl, ip);

    assert.equal((await request()).status, 503);
    const limited = await request();
    assert.equal(limited.status, 429);
    assert.match(limited.headers.get("retry-after"), /^\d+$/);
    assert.equal((await request("203.0.113.2")).status, 503);
  } finally {
    await new Promise((resolve, reject) => {
      quotaServer.close((error) => (error ? reject(error) : resolve()));
    });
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

test("per-user minute limit follows the authenticated user across IPs", async () => {
  const previousMockLlm = process.env.MOCK_LLM;
  const previousApiKey = process.env.OPENAI_API_KEY;
  process.env.MOCK_LLM = "false";
  delete process.env.OPENAI_API_KEY;
  const quotaApp = createApp({
    corsOrigin: "http://allowed.test",
    rateLimitPerMinute: 1,
    dailyQuotaPerIp: 2,
    authenticate: authenticateTestUser,
  });
  const quotaServer = quotaApp.listen(0);
  const quotaAddress = quotaServer.address();
  const quotaUrl = `http://127.0.0.1:${quotaAddress.port}`;

  try {
    assert.equal(
      (await postQuotaEvaluate(quotaUrl, "203.0.113.1", "test-user-a-token"))
        .status,
      503,
    );
    assert.equal(
      (await postQuotaEvaluate(quotaUrl, "203.0.113.2", "test-user-a-token"))
        .status,
      429,
    );
    assert.equal(
      (await postQuotaEvaluate(quotaUrl, "203.0.113.1", "test-user-b-token"))
        .status,
      503,
    );
  } finally {
    await new Promise((resolve, reject) => {
      quotaServer.close((error) => (error ? reject(error) : resolve()));
    });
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

test("per-user daily quota is separate from another user on the same IP", async () => {
  const previousMockLlm = process.env.MOCK_LLM;
  const previousApiKey = process.env.OPENAI_API_KEY;
  process.env.MOCK_LLM = "false";
  delete process.env.OPENAI_API_KEY;
  const quotaApp = createApp({
    corsOrigin: "http://allowed.test",
    rateLimitPerMinute: 2,
    dailyQuotaPerIp: 1,
    authenticate: authenticateTestUser,
  });
  const quotaServer = quotaApp.listen(0);
  const quotaAddress = quotaServer.address();
  const quotaUrl = `http://127.0.0.1:${quotaAddress.port}`;

  try {
    assert.equal(
      (await postQuotaEvaluate(quotaUrl, "203.0.113.1", "test-user-a-token"))
        .status,
      503,
    );
    assert.equal(
      (await postQuotaEvaluate(quotaUrl, "203.0.113.1", "test-user-b-token"))
        .status,
      503,
    );
    const limited = await postQuotaEvaluate(
      quotaUrl,
      "203.0.113.2",
      "test-user-a-token",
    );
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error, /Quota giornaliera/);
  } finally {
    await new Promise((resolve, reject) => {
      quotaServer.close((error) => (error ? reject(error) : resolve()));
    });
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

test("per-IP daily quota returns 429 after the configured number of requests", async () => {
  const previousMockLlm = process.env.MOCK_LLM;
  const previousApiKey = process.env.OPENAI_API_KEY;
  const previousMinuteLimit = process.env.RATE_LIMIT_PER_MINUTE;
  const previousDailyQuota = process.env.DAILY_QUOTA_PER_IP;
  process.env.MOCK_LLM = "false";
  delete process.env.OPENAI_API_KEY;
  process.env.RATE_LIMIT_PER_MINUTE = "2";
  process.env.DAILY_QUOTA_PER_IP = "1";
  const quotaApp = createApp({
    corsOrigin: "http://allowed.test",
    authenticate: authenticateTestRequest,
  });
  const quotaServer = quotaApp.listen(0);
  const quotaAddress = quotaServer.address();
  const quotaUrl = `http://127.0.0.1:${quotaAddress.port}`;

  try {
    const request = () => postQuotaEvaluate(quotaUrl);

    assert.equal((await request()).status, 503);
    const limited = await request();
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error, /Quota giornaliera/);
  } finally {
    await new Promise((resolve, reject) => {
      quotaServer.close((error) => (error ? reject(error) : resolve()));
    });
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
    if (previousMinuteLimit === undefined) {
      delete process.env.RATE_LIMIT_PER_MINUTE;
    } else {
      process.env.RATE_LIMIT_PER_MINUTE = previousMinuteLimit;
    }
    if (previousDailyQuota === undefined) {
      delete process.env.DAILY_QUOTA_PER_IP;
    } else {
      process.env.DAILY_QUOTA_PER_IP = previousDailyQuota;
    }
  }
});

test("MOCK_LLM bypasses the OpenAI quota", async () => {
  const previousMockLlm = process.env.MOCK_LLM;
  process.env.MOCK_LLM = "true";
  const quotaApp = createApp({
    corsOrigin: "http://allowed.test",
    rateLimitPerMinute: 1,
    dailyQuotaPerIp: 1,
    authenticate: authenticateTestUser,
  });
  const quotaServer = quotaApp.listen(0);
  const quotaAddress = quotaServer.address();
  const quotaUrl = `http://127.0.0.1:${quotaAddress.port}`;

  try {
    for (let index = 0; index < 2; index += 1) {
      const response = await postQuotaEvaluate(quotaUrl);
      assert.equal(response.status, 200);
    }
  } finally {
    await new Promise((resolve, reject) => {
      quotaServer.close((error) => (error ? reject(error) : resolve()));
    });
    if (previousMockLlm === undefined) {
      delete process.env.MOCK_LLM;
    } else {
      process.env.MOCK_LLM = previousMockLlm;
    }
  }
});
