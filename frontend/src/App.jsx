import { useState } from "react";
import "./App.css";
import EvaluationForm from "./components/EvaluationForm.jsx";
import EvaluationResponse from "./components/EvaluationResponse.jsx";
import AuthPanel from "./components/AuthPanel.jsx";
import useAuth from "./hooks/useAuth.js";
import useEvaluation from "./hooks/useEvaluation.js";
import { isSupabaseConfigured } from "./supabaseClient.js";

function EvaluationWorkspace({ session, authError, onSignOut }) {
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [condition, setCondition] = useState("buono");
  const [notes, setNotes] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [validationError, setValidationError] = useState("");
  const [resetKey, setResetKey] = useState(0);

  const {
    conversationId,
    result,
    loading,
    error: requestError,
    history,
    canRetry,
    evaluate,
    retry,
    reset,
    clearError,
  } = useEvaluation(session.access_token);

  function handleReset() {
    setCategory("");
    setBrand("");
    setCondition("buono");
    setNotes("");
    setImageFile(null);
    setValidationError("");
    setResetKey((currentKey) => currentKey + 1);
    reset();
  }

  function handleClearError() {
    setValidationError("");
    clearError();
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <h1>LookBook Smart Pricing AI</h1>
          <p>
            Carica una foto o inserisci i dettagli del capo per ottenere una
            stima di prezzo.
          </p>
        </div>
        <button
          className="secondary-button"
          type="button"
          onClick={onSignOut}
        >
          Esci
        </button>
      </header>
      {authError && (
        <p className="auth-message error" role="alert">
          {authError}
        </p>
      )}

      <div className="app-grid">
        <EvaluationForm
          category={category}
          brand={brand}
          condition={condition}
          notes={notes}
          imageFile={imageFile}
          loading={loading}
          hasConversation={Boolean(conversationId)}
          onCategoryChange={setCategory}
          onBrandChange={setBrand}
          onConditionChange={setCondition}
          onNotesChange={setNotes}
          onImageChange={setImageFile}
          onSubmit={evaluate}
          onValidationError={setValidationError}
          validationError={validationError}
          resetKey={resetKey}
        />

        <EvaluationResponse
          conversationId={conversationId}
          error={validationError || requestError}
          result={result}
          history={history}
          loading={loading}
          canRetry={canRetry && Boolean(requestError)}
          onRetry={retry}
          onClearError={handleClearError}
          onReset={handleReset}
        />
      </div>
    </main>
  );
}

export default function App() {
  const { session, loading, error, signOut } = useAuth();

  if (!isSupabaseConfigured) {
    return <AuthPanel />;
  }

  if (loading) {
    return (
      <main className="app-shell">
        <p role="status">Verifica dell'accesso...</p>
      </main>
    );
  }

  if (!session) {
    return <AuthPanel authError={error} />;
  }

  return (
    <EvaluationWorkspace
      key={session.user.id}
      session={session}
      authError={error}
      onSignOut={signOut}
    />
  );
}
