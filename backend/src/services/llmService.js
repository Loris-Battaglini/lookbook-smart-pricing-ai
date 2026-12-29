import { PRICING_SYSTEM_PROMPT } from "../prompts/pricingPrompt.js";

function normalizeBase64Url(imageBase64, mimeType = "image/jpeg") {
  if (!imageBase64) return null;
  if (imageBase64.startsWith("data:")) return imageBase64;
  return `data:${mimeType};base64,${imageBase64}`;
}

function validatePricingJson(data) {
  const valid =
    data &&
    typeof data.suggested_price === "number" &&
    data.range &&
    typeof data.range.min === "number" &&
    typeof data.range.max === "number" &&
    data.range.min <= data.suggested_price &&
    data.suggested_price <= data.range.max &&
    typeof data.motivation === "string" &&
    Array.isArray(data.selling_tips);

  if (!valid) {
    throw new Error("Risposta LLM non conforme allo schema JSON richiesto.");
  }
  return data;
}

export async function evaluateGarmentPricing(input) {
  const {
    category,
    brand,
    condition,
    notes,
    imageBase64,
    mimeType,
    history = [],
  } = input;

  if (process.env.MOCK_LLM === "true") {
    return buildMockEvaluation({
      category,
      brand,
      condition,
      hasImage: Boolean(imageBase64),
    });
  }

  const userParts = [
    {
      type: "text",
      text: JSON.stringify({
        category,
        brand,
        condition,
        notes: notes || "",
        history_count: history.length,
      }),
    },
  ];

  const dataUrl = normalizeBase64Url(imageBase64, mimeType);
  if (dataUrl) {
    userParts.push({
      type: "image_url",
      image_url: { url: dataUrl },
    });
  }

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: PRICING_SYSTEM_PROMPT },
        { role: "user", content: userParts },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Errore API LLM (${response.status}): ${errText}`);
  }

  const completion = await response.json();
  const rawContent = completion.choices?.[0]?.message?.content;
  const parsed = JSON.parse(rawContent);
  return validatePricingJson(parsed);
}
function buildMockEvaluation(input) {
  const baseByCategory = {
    giacca: 65,
    felpa: 35,
    jeans: 40,
    scarpe: 70,
  };
  const normalizedCategory = String(input.category || "").toLowerCase();
  const base = baseByCategory[normalizedCategory] ?? 45;

  const conditionFactors = {
    nuovo: 1.3,
    buono: 1.0,
    usato: 0.75,
  };
  const conditionFactor = conditionFactors[input.condition] ?? 0.75;
  const suggestedPrice = Math.round(base * conditionFactor);

  return {
    suggested_price: suggestedPrice,
    range: {
      min: Math.max(5, Math.round(suggestedPrice * 0.8)),
      max: Math.round(suggestedPrice * 1.25),
    },
    motivation: `Valutazione mock per ${input.brand || "brand sconosciuto"} (${input.category}, condizione: ${input.condition})${input.hasImage ? " con analisi visiva simulata" : ""}.`,
    selling_tips: [
      "Aggiungi foto nitide di etichetta, cuciture e difetti eventuali.",
      "Indica misure reali (spalle, petto, lunghezza) per ridurre i resi.",
    ],
  };
}
