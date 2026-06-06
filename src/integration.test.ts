import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { BlobByteStore } from "./store.js";
import { InMemoryMetadataStore, insertBlobObjectSql } from "./metadata.js";
import { createBlobRouter } from "./server.js";

describe("blob upload/download roundtrip", () => {
  it("presign upload then download returns same bytes", async () => {
    const bytes = new BlobByteStore();
    const metadata = new InMemoryMetadataStore();
    let handler = createBlobRouter({ bytes, metadata, baseUrl: "http://placeholder" });
    const server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    const origin = `http://127.0.0.1:${port}`;
    handler = createBlobRouter({ bytes, metadata, baseUrl: origin });
    server.removeAllListeners("request");
    server.on("request", (req, res) => void handler(req, res));

    const presignRes = await fetch(`${origin}/v1/blobs/presign-upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        org_id: "00000000-0000-0000-0000-000000000001",
        book_id: "00000000-0000-0000-0000-000000000002",
        content_type: "image/jpeg",
        created_by: "00000000-0000-0000-0000-000000000003",
      }),
    });
    assert.equal(presignRes.status, 201);
    const presign = (await presignRes.json()) as { blob_id: string; upload_url: string };
    const payload = Buffer.from("fake-receipt-jpeg-bytes");

    const uploadRes = await fetch(presign.upload_url, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: payload,
    });
    assert.equal(uploadRes.status, 200);

    const dlPresign = await fetch(`${origin}/v1/blobs/${presign.blob_id}/presign-download`, {
      method: "POST",
    });
    assert.equal(dlPresign.status, 200);
    const dl = (await dlPresign.json()) as { download_url: string };
    const downloadRes = await fetch(dl.download_url);
    assert.equal(downloadRes.status, 200);
    const got = Buffer.from(await downloadRes.arrayBuffer());
    assert.equal(got.toString("utf8"), payload.toString("utf8"));

    server.close();
  });

  it("denies delete for wrong org header", async () => {
    const handler = createBlobRouter({
      bytes: new BlobByteStore(),
      metadata: new InMemoryMetadataStore(),
    });
    const server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/v1/blobs/00000000-0000-0000-0000-000000000099`, {
      method: "DELETE",
    });
    server.close();
    assert.equal(res.status, 403);
  });
});

describe("lidb metadata SQL", () => {
  it("emits blob_object insert", () => {
    const sql = insertBlobObjectSql({
      id: "00000000-0000-0000-0000-000000000001",
      org_id: "00000000-0000-0000-0000-000000000002",
      book_id: null,
      storage_key: "org/blob",
      content_type: "application/pdf",
      byte_size: 100,
      sha256: "abc",
      created_by: null,
      created_at: new Date().toISOString(),
    });
    assert.match(sql, /INSERT INTO blob_object/);
  });
});
