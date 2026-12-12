/**
 * The Gmail refresh token is stored encrypted (AES-256-GCM). The key is derived
 * from GOOGLE_CLIENT_SECRET, which only lives in the server's environment, so a
 * copy of the database alone can't read the token. (The token is useless without
 * that secret anyway.)
 */
import crypto from "node:crypto";

const keyFrom = (secret: string) => Buffer.from(crypto.hkdfSync("sha256", secret, "pantry", "gmail-refresh-token", 32));

export function sealToken(token: string, secret: string): string {
  if (!secret) throw new Error("GOOGLE_CLIENT_SECRET is not set");
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function openToken(sealed: string, secret: string): string {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Unreadable stored token");
  const d = crypto.createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}
