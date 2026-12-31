const issuer = "https://auth.mercantec.tech";
const clientId = import.meta.env.VITE_AUTH_CLIENT_ID || "officelab";
const api = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const callback = "/auth/callback";
const redirectUri = location.origin + callback;
const sessionKey = "officelab.session";
const pendingKey = "officelab.pkce";
export const invalidSession = "officelab:invalid-session";
export class LoginError extends Error {}

type Session = { access: string; refresh: string; expiresAt: number };
type Pending = { state: string; verifier: string; returnTo: string; expiresAt: number };

function read<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function beginLogin() {
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const returnTo = location.pathname === callback ? "/" : location.pathname + location.search + location.hash;
  const pending: Pending = { state, verifier, returnTo, expiresAt: Date.now() + 15 * 60_000 };
  sessionStorage.setItem(pendingKey, JSON.stringify(pending));
  const params = new URLSearchParams({
    client_id: clientId, response_type: "code", redirect_uri: redirectUri, state,
    code_challenge_method: "S256", code_challenge: base64Url(new Uint8Array(challenge)),
  });
  location.assign(`${issuer}/oauth/authorize?${params}`);
}

export function logout() {
  sessionStorage.removeItem(pendingKey);
  sessionStorage.removeItem(sessionKey);
  location.replace("/");
}

function invalidate(message: string): never {
  sessionStorage.removeItem(sessionKey);
  window.dispatchEvent(new CustomEvent(invalidSession, { detail: message }));
  throw new LoginError(message);
}

const expired = "Din session er udløbet. Log ind igen.";
const unavailable = "Kunne ikke kontakte Mercantec Auth. Prøv igen.";

async function exchange(fields: Record<string, string>): Promise<Session> {
  const response = await fetch(`${issuer}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, ...fields }),
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    if (response.status === 400 || response.status === 401) {
      invalidate(fields.refresh_token ? expired : "Login kunne ikke gennemføres. Prøv igen.");
    }
    throw new LoginError(unavailable);
  }
  const { access_token: access, refresh_token: refresh, expires_in: seconds } = await response.json();
  if (typeof access !== "string" || !access || typeof refresh !== "string" || !refresh
      || !Number.isFinite(seconds) || seconds <= 0) {
    throw new LoginError(unavailable);
  }
  const next = { access, refresh, expiresAt: Date.now() + seconds * 1000 };
  if (fields.refresh_token && fields.refresh_token !== read<Session>(sessionKey)?.refresh) {
    throw new LoginError(expired);
  }
  sessionStorage.setItem(sessionKey, JSON.stringify(next));
  return next;
}

async function finishLogin() {
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", "/");
  const pending = read<Pending>(pendingKey);
  sessionStorage.removeItem(pendingKey);
  const code = params.get("code");
  if (!pending?.state || !pending.verifier || pending.expiresAt <= Date.now() ||
      params.get("state") !== pending.state || !code || params.has("error")) {
    throw new LoginError("Login blev afbrudt eller er udløbet. Prøv igen.");
  }
  await exchange({
    grant_type: "authorization_code", code, code_verifier: pending.verifier, redirect_uri: redirectUri,
  });
  const target = new URL(pending.returnTo, location.origin);
  return target.origin === location.origin && !target.pathname.startsWith("//")
    ? target.pathname + target.search + target.hash : "/";
}

let refreshing: Promise<Session> | undefined;

function renew(stale: Session) {
  const current = read<Session>(sessionKey);
  if (!current?.refresh) invalidate(expired);
  // A concurrent page request may already have rotated the token.
  if (current.refresh !== stale.refresh) return current;
  refreshing ??= exchange({ grant_type: "refresh_token", refresh_token: current.refresh })
    .finally(() => { refreshing = undefined; });
  return refreshing;
}

export async function authenticatedFetch(path: string, json?: object) {
  const current = read<Session>(sessionKey);
  if (!current?.access) invalidate(expired);
  const body = json && JSON.stringify(json);
  const send = (access: string) => fetch(api + path, {
    method: body ? "POST" : "GET",
    body,
    headers: { Authorization: `Bearer ${access}`, ...(body && { "Content-Type": "application/json" }) },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  const due = current.expiresAt <= Date.now() + 30000;
  let response = await send((due ? await renew(current) : current).access);
  if (!due && response.status === 401) response = await send((await renew(current)).access);
  if (response.status === 401) invalidate(expired);
  // Operations can be forbidden even when monitoring access remains valid.
  if (!body && response.status === 403) invalidate("Din konto har ikke adgang til OfficeLab.");
  return response;
}

// React StrictMode can re-run mount effects. An OAuth code is single-use.
let initialSession: Promise<boolean> | undefined;
export function openSession() {
  initialSession ??= (async () => {
    const target = location.pathname === callback ? await finishLogin() : "";
    if (!read<Session>(sessionKey)) return false;
    const response = await authenticatedFetch("/api/session");
    if (!response.ok || !(await response.json()).authenticated) {
      throw new LoginError("Adgangen kunne ikke bekræftes. Prøv igen.");
    }
    if (target) history.replaceState(null, "", target);
    return true;
  })();
  return initialSession;
}
