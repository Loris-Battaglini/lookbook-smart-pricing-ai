import { Router } from "express";
import { evaluateGarmentPricing } from "../services/llmService.js";
import { appendTurn, getConversation } from "../store/chatStore.js";
import { logger } from "../logger.js";

const MINUTE_WINDOW_MS = 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_CATEGORY_LENGTH = 80;
const MAX_BRAND_LENGTH = 100;
const MAX_NOTES_LENGTH = 1000;
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const VALID_CONDITIONS = new Set(["nuovo", "buono", "usato"]);
const IMAGE_SIGNATURES = {
  "image/jpeg": (bytes) =>
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff,
  "image/png": (bytes) =>
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ),
  "image/gif": (bytes) =>
    bytes.length >= 6 &&
    ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6)),
  "image/webp": (bytes) =>
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP",
};

function validateImagePayload(imageBase64, mimeType) {
  if (imageBase64 === undefined && mimeType === undefined) {
    return { value: {} };
  }
  if (typeof imageBase64 !== "string" || typeof mimeType !== "string") {
    return {
      status: 400,
      error: "Immagine e tipo MIME devono essere forniti insieme.",
    };
  }

  const normalizedMimeType = mimeType.trim().toLowerCase();
  if (!Object.hasOwn(IMAGE_SIGNATURES, normalizedMimeType)) {
    return {
      status: 415,
      error: "Formato immagine non supportato.",
    };
  }

  let base64 = imageBase64;
  let normalizedImageBase64 = imageBase64;
  if (imageBase64.startsWith("data:")) {
    const dataUrlMatch =
      /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(imageBase64);
    if (!dataUrlMatch) {
      return { status: 400, error: "Immagine Base64 non valida." };
    }
    if (dataUrlMatch[1].toLowerCase() !== normalizedMimeType) {
      return {
        status: 415,
        error: "Il tipo MIME non corrisponde all'immagine.",
      };
    }
    base64 = dataUrlMatch[2];
    normalizedImageBase64 = `data:${normalizedMimeType};base64,${base64}`;
  }

  const validBase64 =
    base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(base64);
  if (!validBase64 || base64.length === 0) {
    return { status: 400, error: "Immagine Base64 non valida." };
  }

  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const decodedSize = (base64.length / 4) * 3 - padding;
  if (decodedSize > MAX_IMAGE_SIZE_BYTES) {
    return {
      status: 413,
      error: "L'immagine non può superare 5 MiB.",
    };
  }

  const imageBytes = Buffer.from(base64, "base64");
  if (
    imageBytes.length !== decodedSize ||
    imageBytes.toString("base64") !== base64
  ) {
    return { status: 400, error: "Immagine Base64 non valida." };
  }
  if (!IMAGE_SIGNATURES[normalizedMimeType](imageBytes)) {
    return {
      status: 415,
      error: "Il tipo MIME non corrisponde all'immagine.",
    };
  }

  return {
    value: {
      imageBase64: normalizedImageBase64,
      mimeType: normalizedMimeType,
    },
  };
}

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

function createIdentityQuota({ perMinute, perDay }) {
  const usageByIdentity = new Map();
  let nextCleanupAt = 0;

  return (identity, now = Date.now()) => {
    if (now >= nextCleanupAt) {
      for (const [storedIdentity, usage] of usageByIdentity) {
        if (now >= usage.dayStartedAt + DAY_WINDOW_MS) {
          usageByIdentity.delete(storedIdentity);
        }
      }
      nextCleanupAt = now + MINUTE_WINDOW_MS;
    }

    const key = identity || "unknown";
    let usage = usageByIdentity.get(key);
    if (!usage) {
      usage = {
        minuteStartedAt: now,
        minuteCount: 0,
        dayStartedAt: now,
        dayCount: 0,
      };
      usageByIdentity.set(key, usage);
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
        message: "Quota giornaliera esaurita.",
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
  authenticate,
} = {}) {
  const router = Router();
  const checkIdentityQuota = createIdentityQuota({ perMinute, perDay });

  router.post("/evaluate", authenticate, async (req, res) => {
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

      const imageValidation = validateImagePayload(imageBase64, mimeType);
      if (imageValidation.error) {
        return res
          .status(imageValidation.status)
          .json({ error: imageValidation.error });
      }
      const image = imageValidation.value;

      const ownerId = req.authenticatedUserId;
      const existing = conversationId
        ? await getConversation(conversationId, ownerId)
        : null;
      if (conversationId && !existing) {
        return res.status(404).json({ error: "Conversazione non trovata." });
      }

      if (process.env.MOCK_LLM !== "true") {
        const userId = req.authenticatedUserId;
        const identity =
          typeof userId === "string" && userId.trim()
            ? `user:${userId}`
            : `ip:${req.ip || req.socket.remoteAddress}`;
        const quota = checkIdentityQuota(identity);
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

      const evaluation = await evaluateGarmentPricing({
        ...fields,
        ...image,
        history: existing?.messages || [],
      });

      const conversation = await appendTurn({
        conversationId,
        ownerId,
        userPayload: { ...fields, ...image },
        assistantResponse: evaluation,
      });

      return res.status(200).json({
        conversationId: conversation.id,
        ...evaluation,
        messages: conversation.messages,
      });
    } catch (err) {
      const status = Number.isInteger(err.status) ? err.status : 500;
      logger.error({
        event: "evaluation_failed",
        route: "/api/evaluate",
        status,
      });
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
