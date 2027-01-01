import { useState } from "react";

export default function useEvaluation(accessToken) {
  const [conversationId, setConversationId] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [lastPayload, setLastPayload] = useState(null);

  async function evaluate(payload) {
    setLoading(true);
    setError("");
    setLastPayload(payload);

    try {
      if (!accessToken) {
        throw new Error("Accedi per continuare.");
      }

      const requestPayload = { ...payload };
      if (conversationId) {
        requestPayload.conversationId = conversationId;
      }

      const response = await fetch("/api/evaluate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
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
      setHistory(Array.isArray(data.messages) ? data.messages : []);
      return true;
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Errore durante la valutazione",
      );
      return false;
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setConversationId(null);
    setResult(null);
    setError("");
    setHistory([]);
    setLastPayload(null);
  }

  function clearError() {
    setError("");
  }

  function retry() {
    if (lastPayload) {
      return evaluate(lastPayload);
    }

    return Promise.resolve(false);
  }

  return {
    conversationId,
    result,
    loading,
    error,
    history,
    canRetry: Boolean(lastPayload),
    evaluate,
    retry,
    reset,
    clearError,
  };
}
