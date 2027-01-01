import { Router } from "express";
import { evaluateGarmentPricing } from "../services/llmService.js";
import { appendTurn, getConversation } from "../store/chatStore.js";

const MINUTE_WINDOW_MS = 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_CATEGORY_LENGTH = 80;
const MAX_BRAND_LENGTH = 100;
const MAX_NOTES_LENGTH = 1000;
const VALID_CONDITIONS = new Set(["nuovo", "buono", "usato"]);

function validateEvaluationFields({ category, brand, condition, notes }) {
  if (typeof category !== "string" || category.trim().length === 0) {
    return { error: "La categoria è obbligatoria e deve essere una stringa." };
  }
  if (category.trim().length > MAX_CATEGORY_LENGTH) {
    return {
      error: `La categoria non può superare ${MAX_CATEGORY_LENGTH} caratteri.`,
    };
  }
  if (typeof brand !== "string" || brand.trim().length === 0) {
    return { error: "Il brand è obbligatorio e deve essere una stringa." };
  }
  if (brand.trim().length > MAX_BRAND_LENGTH) {
    return {
      error: `Il brand non può superare ${MAX_BRAND_LENGTH} caratteri.`,
    };
  }
  if (typeof condition !== "string" || !VALID_CONDITIONS.has(condition)) {
    return {
      error: "La condizione deve essere nuovo, buono oppure usato.",
    };
  }
  if (notes !== undefined && typeof notes !== "string") {
    return { error: "Le note devono essere una stringa." };
  }
  if (typeof notes === "string" && notes.length > MAX_NOTES_LENGTH) {
    return {
      error: `Le note non possono superare ${MAX_NOTES_LENGTH} caratteri.`,
    };
  }

  return {
    value: {
      category: category.trim(),
      brand: brand.trim(),
      condition,
      notes: notes?.trim() || "",
    },
  };
}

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

      const validation = validateEvaluationFields({
        category,
        brand,
        condition,
        notes,
      });
      if (validation.error) {
        return res.status(400).json({ error: validation.error });
      }
      const fields = validation.value;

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
        ...fields,
        imageBase64,
        mimeType,
        history: existing?.messages || [],
      });

      const conversation = await appendTurn({
        conversationId,
        userPayload: { ...fields, imageBase64 },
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
