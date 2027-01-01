import test from "node:test";
import assert from "node:assert/strict";
import {
  assertJsonErrorResponse,
  createTestAuthMiddleware,
  createTestStore,
  evaluationPayload,
  postJson,
  startTestServer,
  withEnvironment,
  withQuotaTestApp,
} from "./testSupport.js";

const testStore = await createTestStore("lookbook-server-test-");
process.env.MOCK_LLM = "true";

const authenticateTestUser = createTestAuthMiddleware({
  "test-user-token": "test-user",
  "test-user-a-token": "test-user-a",
  "test-user-b-token": "test-user-b",
});
const authenticateTestRequest = createTestAuthMiddleware(
  { "test-user-token": "test-user" },
  { attachUserId: false },
);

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

async function postEvaluate(origin) {
  return postJson(
    `${baseUrl}/api/evaluate`,
    evaluationPayload({ notes: "Denim chiaro." }),
    { token: "test-user-token", origin },
  );
}

test("CORS allowlist accepts allowed origin and disables X-Powered-By", async () => {
  const response = await postEvaluate("http://allowed.test");

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-Allow-origin"), "http://allowed.test");
  assert.equal(response.headers.get("x-powered-by"), null);
});

test("CORS allowlist rejects disallowed origin cleanly without crashing", async () => {
  const rejected = await postEvaluate("http://disallowed.test");

  await assertJsonErrorResponse(rejected, 403);
  assert.equal(rejected.headers.get("access-control-Allow-origin"), null);

  const allowedAfterRejection = await postEvaluate("http://allowed.test");
  assert.equal(allowedAfterRejection.status, 200);
});

test("evaluate richiede un bearer token", async () => {
  const response = await postJson(
    `${baseUrl}/api/evaluate`,
    evaluationPayload(),
  );

  assert.equal(response.status, 401);
});

test("missing OpenAI key returns structured 503 JSON", async () => {
  await withEnvironment(
    { MOCK_LLM: "false", OPENAI_API_KEY: undefined },
    async () => {
      const response = await postEvaluate("http://allowed.test");
      await assertJsonErrorResponse(response, 503);
    },
  );
});

test("per-IP minute limit returns 429 with Retry-After", async () => {
  await withQuotaTestApp(
    {
      createApp,
      authenticate: authenticateTestRequest,
      rateLimitPerMinute: 1,
      dailyQuotaPerIp: 2,
    },
    async ({ post }) => {
      assert.equal((await post("203.0.113.1")).status, 503);
      const limited = await post("203.0.113.1");
      assert.equal(limited.status, 429);
      assert.match(limited.headers.get("retry-after"), /^\d+$/);
      assert.equal((await post("203.0.113.2")).status, 503);
    },
  );
});

test("per-user minute limit follows the authenticated user across IPs", async () => {
  await withQuotaTestApp(
    {
      createApp,
      authenticate: authenticateTestUser,
      rateLimitPerMinute: 1,
      dailyQuotaPerIp: 2,
    },
    async ({ post }) => {
      assert.equal(
        (await post("203.0.113.1", "test-user-a-token")).status,
        503,
      );
      assert.equal(
        (await post("203.0.113.2", "test-user-a-token")).status,
        429,
      );
      assert.equal(
        (await post("203.0.113.1", "test-user-b-token")).status,
        503,
      );
    },
  );
});

test("per-user daily quota is separate from another user on the same IP", async () => {
  await withQuotaTestApp(
    {
      createApp,
      authenticate: authenticateTestUser,
      rateLimitPerMinute: 2,
      dailyQuotaPerIp: 1,
    },
    async ({ post }) => {
      assert.equal(
        (await post("203.0.113.1", "test-user-a-token")).status,
        503,
      );
      assert.equal(
        (await post("203.0.113.1", "test-user-b-token")).status,
        503,
      );
      const limited = await post("203.0.113.2", "test-user-a-token");
      const data = await assertJsonErrorResponse(limited, 429);
      assert.match(data.error, /Quota giornaliera/);
    },
  );
});

test("per-IP daily quota returns 429 after the configured number of requests", async () => {
  await withQuotaTestApp(
    {
      createApp,
      authenticate: authenticateTestRequest,
      environment: {
        RATE_LIMIT_PER_MINUTE: "2",
        DAILY_QUOTA_PER_IP: "1",
      },
    },
    async ({ post }) => {
      assert.equal((await post()).status, 503);
      const limited = await post();
      const data = await assertJsonErrorResponse(limited, 429);
      assert.match(data.error, /Quota giornaliera/);
    },
  );
});

test("MOCK_LLM bypasses the OpenAI quota", async () => {
  await withQuotaTestApp(
    {
      createApp,
      authenticate: authenticateTestUser,
      rateLimitPerMinute: 1,
      dailyQuotaPerIp: 1,
      environment: { MOCK_LLM: "true" },
    },
    async ({ post }) => {
      for (let index = 0; index < 2; index += 1) {
        assert.equal((await post()).status, 200);
      }
    },
  );
});
