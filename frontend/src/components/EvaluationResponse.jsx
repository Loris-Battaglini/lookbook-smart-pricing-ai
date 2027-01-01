function formatTurnContent(message) {
  if (message.role === "user") {
    const content = message.content || {};
    const notesPart = content.notes ? ` — ${content.notes}` : "";
    return `${content.category || ""} · ${content.brand || ""} · ${content.condition || ""}${notesPart}`;
  }

  const content = message.content || {};
  return content.suggested_price
    ? `Prezzo consigliato: €${content.suggested_price}`
    : "Valutazione completata";
}

export default function EvaluationResponse({
  conversationId,
  error,
  result,
  history,
  loading,
  canRetry,
  onRetry,
  onClearError,
  onReset,
}) {
  const showEmptyState = !result && !error && !loading;

  return (
    <aside className="response-column">
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <div className="error-actions">
            {canRetry && (
              <button type="button" onClick={onRetry} disabled={loading}>
                Riprova
              </button>
            )}
            <button type="button" onClick={onClearError}>
              Chiudi
            </button>
          </div>
        </div>
      )}

      {showEmptyState && (
        <section className="empty-state-card">
          <div className="empty-state-icon" aria-hidden="true">
            €
          </div>
          <span className="eyebrow">La tua valutazione</span>
          <h2>La stima apparirà qui</h2>
          <p>
            Inserisci categoria, marca e condizione. Aggiungi una nota oppure
            carica una foto opzionale del capo, quindi avvia la valutazione.
          </p>
        </section>
      )}

      {result && (
        <section className="evaluation-response">
          <div className="response-heading">
            <div>
              <span className="eyebrow">Valutazione</span>
              <h2>Prezzo consigliato: €{result.suggested_price}</h2>
            </div>
            {conversationId && (
              <button type="button" onClick={onReset} disabled={loading}>
                Nuova valutazione
              </button>
            )}
          </div>

          {conversationId && (
            <p className="conversation-id">
              ID conversazione: <code>{conversationId}</code>
            </p>
          )}

          {result.range && (
            <div className="highlight-grid">
              <div>
                <span>Minimo</span>
                <strong>€{result.range.min}</strong>
              </div>
              <div>
                <span>Consigliato</span>
                <strong>€{result.suggested_price}</strong>
              </div>
              <div>
                <span>Massimo</span>
                <strong>€{result.range.max}</strong>
              </div>
            </div>
          )}

          {result.motivation && <p className="motivation">{result.motivation}</p>}

          {result.selling_tips?.length > 0 && (
            <>
              <h3>Consigli per vendere</h3>
              <ul className="selling-tips">
                {result.selling_tips.map((tip, index) => (
                  <li key={`${tip}-${index}`}>{tip}</li>
                ))}
              </ul>
            </>
          )}

          <details className="raw-response">
            <summary>Risposta tecnica (JSON)</summary>
            <pre>{JSON.stringify(result, null, 2)}</pre>
          </details>
        </section>
      )}

      {history.length > 0 && (
        <section className="conversation-history">
          <h2>Cronologia conversazione</h2>
          <ol>
            {history.map((message, index) => (
              <li key={`${message.timestamp || "turn"}-${index}`}>
                <span>{message.role === "user" ? "Utente" : "Assistente"}</span>
                <p>{formatTurnContent(message)}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </aside>
  );
}
