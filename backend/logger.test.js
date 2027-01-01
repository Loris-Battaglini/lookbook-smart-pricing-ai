import test from "node:test";
import assert from "node:assert/strict";
import { createLogger } from "./src/logger.js";

test("logger emits JSON with safe structured context", () => {
  const lines = [];
  const logger = createLogger({
    level: "debug",
    write: (line) => lines.push(line),
  });

  logger.error({
    event: "evaluation_failed",
    route: "/api/evaluate",
    status: 502,
    conversationId: "private-conversation-id",
    userId: "private-user-id",
    token: "private-token",
    imageBase64: "private-image-data",
    message: "private-user-message",
  });
  logger.info({
    event: "server_started",
    port: 3001,
    secret: "private-secret",
  });

  const entries = lines.map((line) => JSON.parse(line));
  assert.deepEqual(Object.keys(entries[0]).sort(), [
    "event",
    "level",
    "route",
    "status",
    "timestamp",
  ]);
  assert.equal(entries[0].level, "error");
  assert.equal(entries[0].event, "evaluation_failed");
  assert.equal(entries[0].route, "/api/evaluate");
  assert.equal(entries[0].status, 502);
  assert.equal(entries[1].level, "info");
  assert.equal(entries[1].event, "server_started");
  assert.equal(entries[1].port, 3001);
  assert.doesNotMatch(lines.join(""), /private-(conversation-id|user-id|token|image-data|user-message|secret)/);
});

test("LOG_LEVEL filters lower-priority entries and rejects invalid levels", () => {
  const previousLogLevel = process.env.LOG_LEVEL;
  delete process.env.LOG_LEVEL;

  try {
    const defaultLines = [];
    const defaultLogger = createLogger({
      write: (line) => defaultLines.push(line),
    });
    defaultLogger.info({ event: "server_started", port: 3001 });
    defaultLogger.debug({ event: "server_started", port: 3001 });
    assert.equal(defaultLines.length, 1);
    assert.equal(JSON.parse(defaultLines[0]).level, "info");

    process.env.LOG_LEVEL = "warn";
    const configuredLines = [];
    const configuredLogger = createLogger({
      write: (line) => configuredLines.push(line),
    });
    configuredLogger.info({ event: "server_started", port: 3001 });
    configuredLogger.warn({ event: "evaluation_failed", status: 429 });
    assert.equal(configuredLines.length, 1);
    assert.equal(JSON.parse(configuredLines[0]).level, "warn");
    assert.throws(() =>
      createLogger({ level: "verbose", write: () => {} }),
    );
  } finally {
    if (previousLogLevel === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = previousLogLevel;
    }
  }
});
