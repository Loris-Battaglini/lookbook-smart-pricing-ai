const LOG_LEVELS = Object.freeze({
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
});

const SAFE_EVENTS = new Set(["server_started", "evaluation_failed"]);
const SAFE_ROUTES = new Set(["/api/evaluate"]);

function normalizeLevel(level) {
  const normalized = typeof level === "string" ? level.trim().toLowerCase() : "";
  if (!Object.hasOwn(LOG_LEVELS, normalized)) {
    throw new Error("LOG_LEVEL deve essere trace, debug, info, warn, error o fatal.");
  }
  return normalized;
}

function selectSafeContext(context) {
  if (!context || typeof context !== "object") {
    return {};
  }

  const safeContext = {};
  if (SAFE_EVENTS.has(context.event)) {
    safeContext.event = context.event;
  }
  if (SAFE_ROUTES.has(context.route)) {
    safeContext.route = context.route;
  }
  if (Number.isInteger(context.status) && context.status >= 100 && context.status <= 599) {
    safeContext.status = context.status;
  }
  if (Number.isInteger(context.port) && context.port >= 0 && context.port <= 65535) {
    safeContext.port = context.port;
  }
  return safeContext;
}

export function createLogger({
  level = process.env.LOG_LEVEL || "info",
  write = (line) => process.stdout.write(line),
} = {}) {
  const normalizedLevel = normalizeLevel(level);
  if (typeof write !== "function") {
    throw new TypeError("Il writer del logger deve essere una funzione.");
  }

  function emit(entryLevel, context) {
    if (LOG_LEVELS[entryLevel] < LOG_LEVELS[normalizedLevel]) {
      return;
    }

    const entry = {
      timestamp: new Date().toISOString(),
      level: entryLevel,
      ...selectSafeContext(context),
    };
    write(`${JSON.stringify(entry)}\n`);
  }

  return Object.freeze({
    trace: (context) => emit("trace", context),
    debug: (context) => emit("debug", context),
    info: (context) => emit("info", context),
    warn: (context) => emit("warn", context),
    error: (context) => emit("error", context),
    fatal: (context) => emit("fatal", context),
  });
}

export const logger = createLogger();
