const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const POPULAR_CATEGORIES = [
  "Giacca",
  "Felpa",
  "Jeans",
  "Scarpe",
  "Maglietta",
  "Cappotto",
  "Abito",
  "Borsa",
];
const POPULAR_BRANDS = [
  "Nike",
  "Adidas",
  "Levi's",
  "Zara",
  "H&M",
  "Gucci",
  "Prada",
  "The North Face",
];

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Il file immagine non è un data URL valido."));
        return;
      }

      const result = reader.result;
      const base64 = result.split(",")[1];

      if (!base64) {
        reject(new Error("Impossibile leggere il file immagine."));
        return;
      }

      resolve({ base64, mimeType: file.type });
    };
    reader.onerror = () => {
      reject(new Error("Impossibile leggere il file immagine."));
    };
    reader.readAsDataURL(file);
  });
}

export default function EvaluationForm({
  category,
  brand,
  condition,
  notes,
  imageFile,
  loading,
  hasConversation,
  onCategoryChange,
  onBrandChange,
  onConditionChange,
  onNotesChange,
  onImageChange,
  onSubmit,
  onValidationError,
  validationError,
  resetKey,
}) {
  const fileInputRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [categoryMode, setCategoryMode] = useState("select");
  const [brandMode, setBrandMode] = useState("select");
  const selectedCategory =
    categoryMode === "custom" ? "Altro" : category || "";
  const selectedBrand =
    brandMode === "custom" ? "Altro" : brand || "";

  useEffect(() => {
    if (!imageFile) {
      const timeoutId = window.setTimeout(() => setPreviewUrl(""), 0);
      return () => window.clearTimeout(timeoutId);
    }

    const nextPreviewUrl = URL.createObjectURL(imageFile);
    const timeoutId = window.setTimeout(
      () => setPreviewUrl(nextPreviewUrl),
      0,
    );

    return () => {
      window.clearTimeout(timeoutId);
      URL.revokeObjectURL(nextPreviewUrl);
    };
  }, [imageFile]);

  useEffect(() => {
    if (resetKey === 0) {
      return;
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    const timeoutId = window.setTimeout(() => {
      setCategoryMode("select");
      setBrandMode("select");
      setPreviewUrl("");
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [resetKey]);

  function removePhoto() {
    onImageChange(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleCategoryChange(event) {
    const nextCategory = event.target.value;
    if (nextCategory === "Altro") {
      setCategoryMode("custom");
      onCategoryChange("");
      return;
    }

    setCategoryMode("select");
    onCategoryChange(nextCategory);
  }

  function handleBrandChange(event) {
    const nextBrand = event.target.value;
    if (nextBrand === "Altro") {
      setBrandMode("custom");
      onBrandChange("");
      return;
    }

    setBrandMode("select");
    onBrandChange(nextBrand);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!category.trim() || !brand.trim()) {
      onValidationError("Categoria e marca sono obbligatorie.");
      return;
    }

    if (!notes.trim() && !imageFile) {
      onValidationError("Inserisci una nota oppure seleziona una foto.");
      return;
    }

    if (imageFile && !imageFile.type.startsWith("image/")) {
      onValidationError("Il file selezionato deve essere un'immagine.");
      return;
    }

    if (imageFile && imageFile.size > MAX_IMAGE_SIZE_BYTES) {
      onValidationError("L'immagine deve essere più piccola di 5 MB.");
      return;
    }

    onValidationError("");

    const payload = {
      category: category.trim(),
      brand: brand.trim(),
      condition,
      notes: notes.trim(),
    };

    try {
      if (imageFile) {
        const { base64, mimeType } = await fileToBase64(imageFile);
        payload.imageBase64 = base64;
        payload.mimeType = mimeType;
      }

      const submitted = await onSubmit(payload);
      if (submitted) {
        onImageChange(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    } catch (error) {
      onValidationError(error.message);
    }
  }

  let submitLabel = "Valuta capo";
  if (loading) {
    submitLabel = "Valutazione...";
  } else if (hasConversation) {
    submitLabel = "Invia aggiornamento";
  }

  return (
    <form className="evaluation-form" onSubmit={handleSubmit}>
      <fieldset disabled={loading}>
        <legend>Dettagli del capo</legend>

        <div className="form-grid">
          <label>
            <span>Categoria</span>
            <select
              value={selectedCategory}
              onChange={handleCategoryChange}
              required
            >
              <option value="" disabled>
                Seleziona una categoria...
              </option>
              {POPULAR_CATEGORIES.map((popularCategory) => (
                <option key={popularCategory} value={popularCategory}>
                  {popularCategory}
                </option>
              ))}
              <option value="Altro">Altro</option>
            </select>
            {selectedCategory === "Altro" && (
              <input
                value={category}
                onChange={(event) => onCategoryChange(event.target.value)}
                placeholder="Inserisci una categoria..."
                aria-label="Categoria personalizzata"
                required
              />
            )}
          </label>

          <label>
            <span>Marca</span>
            <select
              value={selectedBrand}
              onChange={handleBrandChange}
              required
            >
              <option value="" disabled>
                Seleziona una marca...
              </option>
              {POPULAR_BRANDS.map((popularBrand) => (
                <option key={popularBrand} value={popularBrand}>
                  {popularBrand}
                </option>
              ))}
              <option value="Altro">Altro</option>
            </select>
            {selectedBrand === "Altro" && (
              <input
                value={brand}
                onChange={(event) => onBrandChange(event.target.value)}
                placeholder="Inserisci una marca..."
                aria-label="Marca personalizzata"
                required
              />
            )}
          </label>

          <label>
            <span>Condizione</span>
            <select
              value={condition}
              onChange={(event) => onConditionChange(event.target.value)}
            >
              <option value="nuovo">Nuovo</option>
              <option value="buono">Buono</option>
              <option value="usato">Usato</option>
            </select>
          </label>

          <label className="full-width">
            <span>Note</span>
            <textarea
              value={notes}
              onChange={(event) => onNotesChange(event.target.value)}
              rows="4"
              placeholder="Descrivi tessuto, taglia, difetti o altri dettagli..."
            />
          </label>

          <label className="full-width">
            <span>Foto del capo (opzionale)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(event) =>
                onImageChange(event.target.files?.[0] || null)
              }
            />
          </label>
        </div>

        {previewUrl && (
          <div className="image-preview">
            <img src={previewUrl} alt="Anteprima del capo selezionato" />
            <button type="button" onClick={removePhoto}>
              Rimuovi foto
            </button>
          </div>
        )}

        {validationError && (
          <p className="validation-message" role="alert">
            {validationError}
          </p>
        )}

        <div className="form-actions">
          <button type="submit" disabled={loading}>
            {submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
import { useEffect, useRef, useState } from "react";

