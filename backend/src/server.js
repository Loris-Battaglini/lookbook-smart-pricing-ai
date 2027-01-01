import "dotenv/config";
import express from "express";
import cors from "cors";
import { pathToFileURL } from "node:url";
import { createPricingRouter } from "./routes/pricing.js";
import { createSupabaseAuthMiddleware } from "./supabaseAuth.js";
import { logger } from "./logger.js";

const PORT = process.env.PORT || 3001;
const MAX_BODY_SIZE = process.env.MAX_BODY_SIZE || "15mb";
const DEFAULT_CORS_ORIGIN = "http://localhost:5173";

export function createApp({
  corsOrigin = process.env.CORS_ORIGIN || DEFAULT_CORS_ORIGIN,
  maxBodySize = MAX_BODY_SIZE,
  rateLimitPerMinute,
  dailyQuotaPerIp,
  authenticate = createSupabaseAuthMiddleware(),
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  const allowedOrigins = new Set(
    corsOrigin
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }

        callback(new Error("Origin non consentita dal CORS."));
      },
    }),
  );
  app.use(express.json({ limit: maxBodySize }));
  app.use(
    "/api",
    createPricingRouter({
      ...(rateLimitPerMinute === undefined
        ? {}
        : { perMinute: rateLimitPerMinute }),
      ...(dailyQuotaPerIp === undefined ? {} : { perDay: dailyQuotaPerIp }),
      authenticate,
    }),
  );

  app.use((error, request, response, next) => {
    void request;
    void next;

    if (error.message === "Origin non consentita dal CORS.") {
      return response.status(403).json({
        error: "Origin non consentita dal CORS.",
      });
    }

    if (error.type === "entity.parse.failed") {
      return response.status(400).json({
        error: "Payload JSON non valido.",
      });
    }

    if (error.type === "entity.too.large") {
      return response.status(413).json({
        error: "La richiesta supera la dimensione massima consentita.",
      });
    }

    return response.status(500).json({
      error: error.message || "Errore interno del server.",
    });
  });

  return app;
}

const app = createApp();

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const server = app.listen(PORT, () => {
    const address = server.address();
    logger.info({
      event: "server_started",
      port: typeof address === "object" && address ? address.port : undefined,
    });
  });
}

export default app;
