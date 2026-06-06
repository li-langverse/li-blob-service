import { createHash } from "node:crypto";

export class BlobByteStore {
  private objects = new Map<string, Buffer>();

  put(storageKey: string, data: Buffer): { sha256: string; byte_size: number } {
    this.objects.set(storageKey, Buffer.from(data));
    const sha256 = createHash("sha256").update(data).digest("hex");
    return { sha256, byte_size: data.length };
  }

  get(storageKey: string): Buffer | null {
    return this.objects.get(storageKey) ?? null;
  }

  delete(storageKey: string): boolean {
    return this.objects.delete(storageKey);
  }
}
