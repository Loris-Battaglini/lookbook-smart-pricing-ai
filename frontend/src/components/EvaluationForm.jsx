const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = String(reader.result);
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
  onReset,
}) {
  async function handleSubmit(event) {
    event.preventDefault();

    if (!category.trim() || !brand.trim()) {
      onValidationError("Categoria e brand sono obbligatori.");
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

      await onSubmit(payload);
    } catch (error) {
      onValidationError(error.message);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: "grid", gap: "0.75rem" }}>
      <label>
        Categoria
        <input
          value={category}
          onChange={(event) => onCategoryChange(event.target.value)}
          required
        />
      </label>

      <label>
        Brand
        <input
          value={brand}
          onChange={(event) => onBrandChange(event.target.value)}
          required
        />
      </label>

      <label>
        Condizione
        <select
          value={condition}
          onChange={(event) => onConditionChange(event.target.value)}
        >
          <option value="nuovo">Nuovo</option>
          <option value="buono">Buono</option>
          <option value="usato">Usato</option>
        </select>
      </label>

      <label>
        Note
        <textarea
          value={notes}
          onChange={(event) => onNotesChange(event.target.value)}
        />
      </label>

      <label>
        Foto del capo (opzionale)
        <input
          type="file"
          accept="image/*"
          onChange={(event) =>
            onImageChange(event.target.files?.[0] || null)
          }
        />
      </label>

      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button type="submit" disabled={loading}>
          {loading
            ? "Valutazione..."
            : hasConversation
              ? "Invia aggiornamento"
              : "Valuta capo"}
        </button>
        {hasConversation && (
          <button type="button" onClick={onReset}>
            Nuova valutazione
          </button>
        )}
      </div>
    </form>
  );
}
