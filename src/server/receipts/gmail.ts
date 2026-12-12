/**
 * Google sign-in (OAuth 2.0, read-only Gmail scope) and the few Gmail API calls
 * Pantry makes: search, read one message, and the account's address. Pantry
 * never sends, changes, labels or deletes mail. `fetch` is injectable for tests.
 */
import { parseGmailMessage, type GmailRawMessage, type MailMessage } from "./mail";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}
type Fetch = typeof fetch;

/** Google said the stored sign-in no longer works (revoked, expired, password change). */
export class GoogleAuthExpired extends Error {}

export function googleConfig(appUrl: string): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirectUri: `${appUrl}/api/gmail/callback` };
}

export function authUrl(cfg: GoogleConfig, state: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent", // always returns a refresh token
    include_granted_scopes: "false",
    state,
  });
  return `${AUTH_URL}?${q}`;
}

async function tokenCall(f: Fetch, body: Record<string, string>) {
  const res = await f(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  const data = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok) {
    if (data.error === "invalid_grant") throw new GoogleAuthExpired("Google sign-in expired or was removed. Connect Gmail again.");
    throw new Error(`Google token request failed (${res.status} ${data.error ?? ""})`.trim());
  }
  return data;
}

export async function exchangeCode(cfg: GoogleConfig, code: string, f: Fetch = fetch) {
  const d = await tokenCall(f, { code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: "authorization_code" });
  if (!d.refresh_token) throw new Error("Google didn't return a refresh token. Remove Pantry from your Google account's third-party access and connect again.");
  const scopes = (d.scope ?? "").split(" ");
  if (!scopes.includes(GMAIL_SCOPE)) throw new Error("Gmail read access wasn't granted. Connect again and tick the Gmail box.");
  return { refreshToken: d.refresh_token, accessToken: d.access_token!, scope: d.scope! };
}

export async function accessToken(cfg: GoogleConfig, refreshToken: string, f: Fetch = fetch): Promise<string> {
  const d = await tokenCall(f, { refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: "refresh_token" });
  return d.access_token!;
}

export async function revoke(token: string, f: Fetch = fetch): Promise<void> {
  await f(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) }).catch(() => undefined);
}

export interface GmailApi {
  profileEmail(): Promise<string>;
  /** Message ids matching a Gmail search, newest first, at most `max`. */
  search(q: string, max: number): Promise<string[]>;
  get(id: string): Promise<MailMessage>;
}

export function gmailApi(token: string, f: Fetch = fetch): GmailApi {
  const call = async <T>(path: string): Promise<T> => {
    const res = await f(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) throw new GoogleAuthExpired("Google sign-in expired. Connect Gmail again.");
    if (!res.ok) throw new Error(`Gmail request failed (${res.status})`);
    return (await res.json()) as T;
  };
  return {
    async profileEmail() {
      return (await call<{ emailAddress: string }>("/profile")).emailAddress;
    },
    async search(q, max) {
      const ids: string[] = [];
      let page: string | undefined;
      do {
        const qs = new URLSearchParams({ q, maxResults: String(Math.min(100, max - ids.length)) });
        if (page) qs.set("pageToken", page);
        const r = await call<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${qs}`);
        ids.push(...(r.messages ?? []).map((m) => m.id));
        page = r.nextPageToken;
      } while (page && ids.length < max);
      return ids;
    },
    async get(id) {
      return parseGmailMessage(await call<GmailRawMessage>(`/messages/${encodeURIComponent(id)}?format=full`));
    },
  };
}
