import { Router } from "express";
import { evaluateGarmentPricing } from "../services/llmService.js";
import { appendTurn, getConversation } from "../store/chatStore.js";

const router = Router();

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
    console.error("Errore /api/evaluate:", err);
    return res.status(500).json({
      error: err.message || "Errore interno durante la valutazione.",
    });
  }
});

export default router;
