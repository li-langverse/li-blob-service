import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import type { BlobByteStore } from "./store.js";
import type { BlobObjectRecord, MetadataStore } from "./metadata.js";
import {
  newBlobId,
  presignSecret,
  presignTtlSec,
  signPresign,
  verifyPresign,
} from "./presign.js";

export type BlobServiceDeps = {
  bytes: BlobByteStore;
  metadata: MetadataStore;
  baseUrl?: string;
};

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export function storageKey(orgId: string, bookId: string | undefined, blobId: string): string {
  return bookId ? `${orgId}/${bookId}/${blobId}` : `${orgId}/${blobId}`;
}

export async function handlePresignUpload(
  req: IncomingMessage,
  res: ServerResponse,
  deps: BlobServiceDeps
): Promise<void> {
  const body = JSON.parse((await readBody(req)).toString("utf8")) as {
    org_id: string;
    book_id?: string;
    content_type?: string;
    created_by?: string;
  };
  if (!body.org_id) {
    json(res, 400, { error: "org_id required" });
    return;
  }
  const blobId = newBlobId();
  const key = storageKey(body.org_id, body.book_id, blobId);
  const exp = Math.floor(Date.now() / 1000) + presignTtlSec();
  const token = signPresign(
    { blobId, orgId: body.org_id, bookId: body.book_id, method: "PUT", exp },
    presignSecret()
  );
  const base = deps.baseUrl ?? "http://127.0.0.1:8091";
  const record: BlobObjectRecord = {
    id: blobId,
    org_id: body.org_id,
    book_id: body.book_id ?? null,
    storage_key: key,
    content_type: body.content_type ?? null,
    byte_size: null,
    sha256: null,
    created_by: body.created_by ?? null,
    created_at: new Date().toISOString(),
  };
  await deps.metadata.insert(record);
  json(res, 201, {
    blob_id: blobId,
    upload_url: `${base}/v1/blobs/upload?token=${encodeURIComponent(token)}`,
    expires_at: exp,
    storage_key: key,
  });
}

export async function handlePresignedUpload(
  req: IncomingMessage,
  res: ServerResponse,
  deps: BlobServiceDeps,
  token: string
): Promise<void> {
  const payload = verifyPresign(token, presignSecret());
  if (payload.method !== "PUT") {
    json(res, 405, { error: "method_not_allowed" });
    return;
  }
  const meta = await deps.metadata.get(payload.blobId);
  if (!meta || meta.org_id !== payload.orgId) {
    json(res, 404, { error: "not_found" });
    return;
  }
  const data = await readBody(req);
  const { sha256, byte_size } = deps.bytes.put(meta.storage_key, data);
  await deps.metadata.insert({
    ...meta,
    byte_size,
    sha256,
    content_type: req.headers["content-type"]?.toString() ?? meta.content_type,
  });
  json(res, 200, { blob_id: meta.id, sha256, byte_size });
}

export async function handlePresignDownload(
  req: IncomingMessage,
  res: ServerResponse,
  deps: BlobServiceDeps,
  blobId: string
): Promise<void> {
  const meta = await deps.metadata.get(blobId);
  if (!meta) {
    json(res, 404, { error: "not_found" });
    return;
  }
  const exp = Math.floor(Date.now() / 1000) + presignTtlSec();
  const token = signPresign(
    { blobId, orgId: meta.org_id, bookId: meta.book_id ?? undefined, method: "GET", exp },
    presignSecret()
  );
  const base = deps.baseUrl ?? "http://127.0.0.1:8091";
  json(res, 200, {
    download_url: `${base}/v1/blobs/download?token=${encodeURIComponent(token)}`,
    expires_at: exp,
    content_type: meta.content_type,
    byte_size: meta.byte_size,
  });
}

export async function handlePresignedDownload(
  res: ServerResponse,
  deps: BlobServiceDeps,
  token: string
): Promise<void> {
  const payload = verifyPresign(token, presignSecret());
  if (payload.method !== "GET") {
    json(res, 405, { error: "method_not_allowed" });
    return;
  }
  const meta = await deps.metadata.get(payload.blobId);
  if (!meta) {
    json(res, 404, { error: "not_found" });
    return;
  }
  const data = deps.bytes.get(meta.storage_key);
  if (!data) {
    json(res, 404, { error: "bytes_missing" });
    return;
  }
  res.writeHead(200, {
    "Content-Type": meta.content_type ?? "application/octet-stream",
    "Content-Length": data.length,
    "X-Blob-Sha256": meta.sha256 ?? createHash("sha256").update(data).digest("hex"),
  });
  res.end(data);
}

export async function handleDelete(
  res: ServerResponse,
  deps: BlobServiceDeps,
  blobId: string,
  orgId: string
): Promise<void> {
  const meta = await deps.metadata.get(blobId);
  if (!meta || meta.org_id !== orgId) {
    json(res, 404, { error: "not_found" });
    return;
  }
  deps.bytes.delete(meta.storage_key);
  await deps.metadata.delete(blobId);
  json(res, 204, {});
}

export function createBlobRouter(deps: BlobServiceDeps) {
  return async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") {
      json(res, 200, { ok: true });
      return;
    }
    if (url.pathname === "/v1/blobs/presign-upload" && req.method === "POST") {
      await handlePresignUpload(req, res, deps);
      return;
    }
    if (url.pathname === "/v1/blobs/upload" && req.method === "PUT") {
      const token = url.searchParams.get("token");
      if (!token) {
        json(res, 400, { error: "token required" });
        return;
      }
      await handlePresignedUpload(req, res, deps, token);
      return;
    }
    if (url.pathname === "/v1/blobs/download" && req.method === "GET") {
      const token = url.searchParams.get("token");
      if (!token) {
        json(res, 400, { error: "token required" });
        return;
      }
      await handlePresignedDownload(res, deps, token);
      return;
    }
    const dlMatch = url.pathname.match(/^\/v1\/blobs\/([^/]+)\/presign-download$/);
    if (dlMatch && req.method === "POST") {
      await handlePresignDownload(req, res, deps, dlMatch[1]!);
      return;
    }
    const delMatch = url.pathname.match(/^\/v1\/blobs\/([^/]+)$/);
    if (delMatch && req.method === "DELETE") {
      const orgId = req.headers["x-books-org-id"]?.toString();
      if (!orgId) {
        json(res, 403, { error: "org_forbidden" });
        return;
      }
      await handleDelete(res, deps, delMatch[1]!, orgId);
      return;
    }
    json(res, 404, { error: "not_found" });
  };
}
