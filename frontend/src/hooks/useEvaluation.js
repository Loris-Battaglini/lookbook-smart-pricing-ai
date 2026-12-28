import { useState } from "react";

export default function useEvaluation() {
  const [conversationId, setConversationId] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function evaluate(payload) {
    setLoading(true);
    setError("");

    try {
      const requestPayload = { ...payload };
      if (conversationId) {
        requestPayload.conversationId = conversationId;
      }

      const response = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      });

      const responseText = await response.text();
      let data = {};

      if (responseText) {
        try {
          data = JSON.parse(responseText);
        } catch {
          throw new Error("Risposta non valida dal server.");
        }
      }

      if (!data || typeof data !== "object") {
        throw new Error("Risposta non valida dal server.");
      }

      if (!response.ok) {
        throw new Error(data.error || "Errore durante la valutazione");
      }

      setConversationId(data.conversationId);
      setResult(data);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Errore durante la valutazione",
      );
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setConversationId(null);
    setResult(null);
    setError("");
  }

  return {
    conversationId,
    result,
    loading,
    error,
    evaluate,
    reset,
  };
}
