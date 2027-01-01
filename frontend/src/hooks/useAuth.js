import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient.js";

export default function useAuth() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) {
      return undefined;
    }

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setError("");
      setLoading(false);
    });

    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return;
        setSession(data.session);
        if (sessionError) {
          setError("Impossibile verificare la sessione. Riprova.");
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Impossibile verificare la sessione. Riprova.");
        setLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function signOut() {
    if (!supabase) return false;

    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        setError("Impossibile terminare la sessione. Riprova.");
        return false;
      }
    } catch {
      setError("Impossibile terminare la sessione. Riprova.");
      return false;
    }

    setError("");
    return true;
  }

  return { session, loading, error, signOut };
}
