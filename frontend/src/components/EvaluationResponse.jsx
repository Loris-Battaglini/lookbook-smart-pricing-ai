export default function EvaluationResponse({ conversationId, error, result }) {
  return (
    <>
      {error && <p style={{ color: "crimson" }}>{error}</p>}

      {result && (
        <section
          style={{
            marginTop: "1.5rem",
            padding: "1rem",
            border: "1px solid #ddd",
          }}
        >
          <h2>Prezzo consigliato: €{result.suggested_price}</h2>
          <p>
            Range: €{result.range.min} – €{result.range.max}
          </p>
          <p>{result.motivation}</p>
          <h3>Consigli per vendere</h3>
          <ul>
            {result.selling_tips.map((tip, index) => (
              <li key={`${tip}-${index}`}>{tip}</li>
            ))}
          </ul>
          {conversationId && <small>Conversation ID: {conversationId}</small>}
        </section>
      )}
    </>
  );
}
