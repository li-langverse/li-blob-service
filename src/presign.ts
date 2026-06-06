import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type PresignPayload = {
  blobId: string;
  orgId: string;
  bookId?: string;
  method: "PUT" | "GET" | "DELETE";
  exp: number;
};

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s, "base64url");
}

export function signPresign(payload: PresignPayload, secret: string): string {
  const body = JSON.stringify(payload);
  const sig = createHmac("sha256", secret).update(body).digest();
  return `${b64url(Buffer.from(body))}.${b64url(sig)}`;
}

export function verifyPresign(token: string, secret: string): PresignPayload {
  const [bodyB64, sigB64] = token.split(".");
  if (!bodyB64 || !sigB64) throw new Error("invalid_presign");
  const body = fromB64url(bodyB64).toString("utf8");
  const expected = createHmac("sha256", secret).update(body).digest();
  const got = fromB64url(sigB64);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) {
    throw new Error("invalid_presign_signature");
  }
  const payload = JSON.parse(body) as PresignPayload;
  if (payload.exp < Math.floor(Date.now() / 1000)) throw new Error("presign_expired");
  return payload;
}

export function presignTtlSec(): number {
  return Number(process.env.BLOB_PRESIGN_TTL_SEC ?? 900);
}

export function presignSecret(): string {
  return process.env.BLOB_PRESIGN_SECRET ?? "dev-blob-presign-secret";
}

export function newBlobId(): string {
  return randomUUID();
}
