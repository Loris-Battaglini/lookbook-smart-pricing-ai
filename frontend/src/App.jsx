import { useState } from "react";
import "./App.css";

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const base64 = result.split(",")[1];
      resolve({ base64, mimeType: file.type });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [category, setCategory] = useState("Giacca");
  const [brand, setBrand] = useState("");
  const [condition, setCondition] = useState("buono");
  const [notes, setNotes] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [conversationId, setConversationId] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const payload = { category, brand, condition, notes };
      if (conversationId) payload.conversationId = conversationId;

      if (imageFile) {
        const { base64, mimeType } = await fileToBase64(imageFile);
        payload.imageBase64 = base64;
        payload.mimeType = mimeType;
      }

      const res = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Errore durante la valutazione");

      setConversationId(data.conversationId);
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleReset() {
    setConversationId(null);
    setResult(null);
    setNotes("");
    setImageFile(null);
    setError("");
  }

  return (
    <main style={{ maxWidth: 640, margin: "2rem auto", fontFamily: "sans-serif" }}>
      <h1>LookBook Smart Pricing AI</h1>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: "0.75rem" }}>
        <label>
          Categoria
          <input value={category} onChange={(e) => setCategory(e.target.value)} required />
        </label>

        <label>
          Brand
          <input value={brand} onChange={(e) => setBrand(e.target.value)} required />
        </label>

        <label>
          Condizione
          <select value={condition} onChange={(e) => setCondition(e.target.value)}>
            <option value="nuovo">Nuovo</option>
            <option value="buono">Buono</option>
            <option value="usato">Usato</option>
          </select>
        </label>

        <label>
          Note
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>

        <label>
          Foto del capo (opzionale)
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setImageFile(e.target.files?.[0] || null)}
          />
        </label>

        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button type="submit" disabled={loading}>
            {loading ? "Valutazione..." : conversationId ? "Invia aggiornamento" : "Valuta capo"}
          </button>
          {conversationId && (
            <button type="button" onClick={handleReset}>
              Nuova valutazione
            </button>
          )}
        </div>
      </form>

      {error && <p style={{ color: "crimson" }}>{error}</p>}

      {result && (
        <section style={{ marginTop: "1.5rem", padding: "1rem", border: "1px solid #ddd" }}>
          <h2>Prezzo consigliato: €{result.suggested_price}</h2>
          <p>
            Range: €{result.range.min} – €{result.range.max}
          </p>
          <p>{result.motivation}</p>
          <h3>Consigli per vendere</h3>
          <ul>
            {result.selling_tips.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
          <small>Conversation ID: {result.conversationId}</small>
        </section>
      )}
    </main>
  );
}
