import { useState } from "react";
import { isSupabaseConfigured, supabase } from "../supabaseClient.js";

export default function AuthPanel({ authError = "" }) {
  const [mode, setMode] = useState("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    if (!supabase) return;

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const result =
        mode === "signIn"
          ? await supabase.auth.signInWithPassword({
              email: email.trim(),
              password,
            })
          : await supabase.auth.signUp({
              email: email.trim(),
              password,
            });

      if (result.error) {
        setError(
          mode === "signIn"
            ? "Accesso non riuscito. Controlla email e password."
            : "Registrazione non riuscita. Verifica i dati e riprova.",
        );
      } else if (mode === "signUp" && !result.data.session) {
        setMessage(
          "Registrazione completata. Controlla la posta per confermare l'indirizzo email.",
        );
      }
    } catch {
      setError("Servizio di autenticazione non disponibile. Riprova.");
    } finally {
      setLoading(false);
    }
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="app-shell">
        <header className="app-header">
          <h1>LookBook Smart Pricing AI</h1>
          <p>Accedi per valutare i tuoi capi e ritrovare le conversazioni.</p>
        </header>
        <section className="auth-card" role="alert">
          <h2>Autenticazione non configurata</h2>
          <p>
            Imposta <code>VITE_SUPABASE_URL</code> e{" "}
            <code>VITE_SUPABASE_ANON_KEY</code> nell'ambiente frontend.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <h1>LookBook Smart Pricing AI</h1>
        <p>Accedi per valutare i tuoi capi e ritrovare le conversazioni.</p>
      </header>

      <section className="auth-card">
        <h2>{mode === "signIn" ? "Accedi" : "Crea un account"}</h2>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input
              autoComplete="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Password
            <input
              autoComplete={
                mode === "signIn" ? "current-password" : "new-password"
              }
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={6}
              required
            />
          </label>
          {(error || authError) && (
            <p className="auth-message error" role="alert">
              {error || authError}
            </p>
          )}
          {message && (
            <p className="auth-message" role="status">
              {message}
            </p>
          )}
          <button type="submit" disabled={loading}>
            {loading
              ? "Attendi..."
              : mode === "signIn"
                ? "Accedi"
                : "Crea account"}
          </button>
        </form>
        <button
          className="auth-mode-toggle"
          type="button"
          onClick={() => {
            setMode(mode === "signIn" ? "signUp" : "signIn");
            setError("");
            setMessage("");
          }}
        >
          {mode === "signIn"
            ? "Non hai un account? Registrati"
            : "Hai già un account? Accedi"}
        </button>
      </section>
    </main>
  );
}
