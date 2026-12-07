/**
 * Image/object storage. S3-compatible (Cloudflare R2, etc.) when STORAGE_BUCKET is
 * set, otherwise a local directory (MEDIA_DIR, e.g. a Railway volume). Objects are
 * only ever served through the access-checked /media/[id] route.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

export interface Storage {
  kind: "s3" | "local";
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
}

const safeKey = (key: string) => {
  if (!/^[a-z0-9][a-z0-9/_.-]{0,200}$/i.test(key) || key.includes("..")) throw new Error("Invalid storage key");
  return key;
};

export function localStorage(dir: string): Storage {
  return {
    kind: "local",
    async put(key, body) {
      const p = path.join(dir, safeKey(key));
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, body);
    },
    async get(key) {
      try {
        return await fs.readFile(path.join(dir, safeKey(key)));
      } catch {
        return null;
      }
    },
  };
}

export function s3Storage(opts: { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region?: string }): Storage {
  const aws = new AwsClient({ accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey, service: "s3", region: opts.region || "auto" });
  const url = (key: string) => `${opts.endpoint.replace(/\/$/, "")}/${opts.bucket}/${safeKey(key)}`;
  return {
    kind: "s3",
    async put(key, body, contentType) {
      const res = await aws.fetch(url(key), { method: "PUT", body: new Uint8Array(body), headers: { "Content-Type": contentType } });
      if (!res.ok) throw new Error(`Storage PUT failed: ${res.status}`);
    },
    async get(key) {
      const res = await aws.fetch(url(key));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Storage GET failed: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },
  };
}

let instance: Storage | null = null;
export function getStorage(): Storage {
  if (instance) return instance;
  const { STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_KEY, STORAGE_SECRET, STORAGE_REGION, MEDIA_DIR } = process.env;
  instance =
    STORAGE_BUCKET && STORAGE_ENDPOINT && STORAGE_KEY && STORAGE_SECRET
      ? s3Storage({ endpoint: STORAGE_ENDPOINT, bucket: STORAGE_BUCKET, accessKeyId: STORAGE_KEY, secretAccessKey: STORAGE_SECRET, region: STORAGE_REGION })
      : localStorage(path.resolve(MEDIA_DIR || ".data/media"));
  return instance;
}
