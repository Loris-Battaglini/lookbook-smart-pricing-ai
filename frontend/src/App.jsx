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

  const {
    conversationId,
    result,
    loading,
    error: requestError,
    evaluate,
    reset,
  } = useEvaluation();

  function handleReset() {
    setNotes("");
    setImageFile(null);
    setValidationError("");
    reset();
  }

  return (
    <main style={{ maxWidth: 640, margin: "2rem auto", fontFamily: "sans-serif" }}>
      <h1>LookBook Smart Pricing AI</h1>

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
        onReset={handleReset}
      />

      <EvaluationResponse
        conversationId={conversationId}
        error={validationError || requestError}
        result={result}
      />
    </main>
  );
}
