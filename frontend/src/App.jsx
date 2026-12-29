import { useState } from "react";
import "./App.css";
import EvaluationForm from "./components/EvaluationForm.jsx";
import EvaluationResponse from "./components/EvaluationResponse.jsx";
import useEvaluation from "./hooks/useEvaluation.js";

export default function App() {
  const [category, setCategory] = useState("Giacca");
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
  } = useEvaluation();

  function handleReset() {
    setCategory("Giacca");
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
        <h1>LookBook Smart Pricing AI</h1>
        <p>
          Carica una foto o inserisci i dettagli del capo per ottenere una
          stima di prezzo.
        </p>
      </header>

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
