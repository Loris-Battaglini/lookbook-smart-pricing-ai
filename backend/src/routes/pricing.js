import { Router } from "express";
import { evaluateGarmentPricing } from "../services/llmService.js";
import { appendTurn, getConversation } from "../store/chatStore.js";

const MINUTE_WINDOW_MS = 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;

function readPositiveInteger(name, defaultValue) {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} deve essere un intero positivo.`);
  }
  return parsed;
}

function createIpQuota({ perMinute, perDay }) {
  const usageByIp = new Map();
  let nextCleanupAt = 0;

  return (ip, now = Date.now()) => {
    if (now >= nextCleanupAt) {
      for (const [storedIp, usage] of usageByIp) {
        if (now >= usage.dayStartedAt + DAY_WINDOW_MS) {
          usageByIp.delete(storedIp);
        }
      }
      nextCleanupAt = now + MINUTE_WINDOW_MS;
    }

    const key = ip || "unknown";
    let usage = usageByIp.get(key);
    if (!usage) {
      usage = {
        minuteStartedAt: now,
        minuteCount: 0,
        dayStartedAt: now,
        dayCount: 0,
      };
      usageByIp.set(key, usage);
    }

    if (now >= usage.minuteStartedAt + MINUTE_WINDOW_MS) {
      usage.minuteStartedAt = now;
      usage.minuteCount = 0;
    }
    if (now >= usage.dayStartedAt + DAY_WINDOW_MS) {
      usage.dayStartedAt = now;
      usage.dayCount = 0;
    }

    if (usage.minuteCount >= perMinute) {
      return {
        allowed: false,
        retryAfterMs: usage.minuteStartedAt + MINUTE_WINDOW_MS - now,
        message: "Limite di richieste al minuto raggiunto. Riprova più tardi.",
      };
    }
    if (usage.dayCount >= perDay) {
      return {
        allowed: false,
        retryAfterMs: usage.dayStartedAt + DAY_WINDOW_MS - now,
        message: "Quota giornaliera per questo IP esaurita.",
      };
    }

    usage.minuteCount += 1;
    usage.dayCount += 1;
    return { allowed: true };
  }
}

export function createPricingRouter({
  perMinute = readPositiveInteger("RATE_LIMIT_PER_MINUTE", 5),
  perDay = readPositiveInteger("DAILY_QUOTA_PER_IP", 50),
} = {}) {
  const router = Router();
  const checkIpQuota = createIpQuota({ perMinute, perDay });

  router.post("/evaluate", async (req, res) => {
    try {
      const body = req.body || {};
      const {
        conversationId,
        category,
        brand,
        condition,
        notes,
        imageBase64,
        mimeType,
      } = body;

      if (!category || !brand || !condition) {
        return res.status(400).json({
          error: "Campi obbligatori mancanti: category, brand, condition.",
        });
      }

      if (process.env.MOCK_LLM !== "true") {
        const quota = checkIpQuota(req.ip || req.socket.remoteAddress);
        if (!quota.allowed) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil(quota.retryAfterMs / 1000),
          );
          return res
            .set("Retry-After", String(retryAfterSeconds))
            .status(429)
            .json({ error: quota.message });
        }
      }

      const existing = conversationId
        ? await getConversation(conversationId)
        : null;
      const evaluation = await evaluateGarmentPricing({
        category,
        brand,
        condition,
        notes,
        imageBase64,
        mimeType,
        history: existing?.messages || [],
      });

      const conversation = await appendTurn({
        conversationId,
        userPayload: { category, brand, condition, notes, imageBase64 },
        assistantResponse: evaluation,
      });

      return res.status(200).json({
        conversationId: conversation.id,
        ...evaluation,
        messages: conversation.messages,
      });
    } catch (err) {
      if (err.publicMessage) {
        console.error("Errore /api/evaluate:", err.publicMessage);
      } else {
        console.error("Errore interno /api/evaluate");
      }
      const status = Number.isInteger(err.status) ? err.status : 500;
      return res.status(status).json({
        error:
          err.publicMessage ||
          (status === 500
            ? "Errore interno durante la valutazione."
            : "Errore durante la valutazione."),
      });
    }
  });

  return router;
}
