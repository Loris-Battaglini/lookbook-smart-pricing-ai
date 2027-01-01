const AUTH_REQUIRED_MESSAGE = "Autenticazione richiesta o non valida.";
const AUTH_UNAVAILABLE_MESSAGE =
  "Verifica dell'autenticazione temporaneamente non disponibile.";

export function createSupabaseAuthMiddleware({
  supabaseUrl = process.env.SUPABASE_URL,
  anonKey = process.env.SUPABASE_ANON_KEY,
  fetchImpl = globalThis.fetch,
} = {}) {
  return async (req, res, next) => {
    const authorization = req.get("authorization") || "";
    const tokenMatch = /^Bearer\s+(\S+)$/i.exec(authorization);
    if (!tokenMatch) {
      return res.status(401).json({ error: AUTH_REQUIRED_MESSAGE });
    }

    if (!supabaseUrl?.trim() || !anonKey?.trim()) {
      return res.status(503).json({ error: AUTH_UNAVAILABLE_MESSAGE });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    let response;
    try {
      response = await fetchImpl(
        `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/user`,
        {
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${tokenMatch[1]}`,
          },
          signal: controller.signal,
        },
      );
    } catch {
      return res.status(503).json({ error: AUTH_UNAVAILABLE_MESSAGE });
    } finally {
      clearTimeout(timeoutId);
    }

    if (response.status === 401 || response.status === 403) {
      return res.status(401).json({ error: AUTH_REQUIRED_MESSAGE });
    }
    if (!response.ok) {
      return res.status(503).json({ error: AUTH_UNAVAILABLE_MESSAGE });
    }

    let user;
    try {
      user = await response.json();
    } catch {
      return res.status(503).json({ error: AUTH_UNAVAILABLE_MESSAGE });
    }

    if (typeof user?.id !== "string" || user.id.trim().length === 0) {
      return res.status(503).json({ error: AUTH_UNAVAILABLE_MESSAGE });
    }

    req.authenticatedUserId = user.id;
    return next();
  };
}
