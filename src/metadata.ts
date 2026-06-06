export type BlobObjectRecord = {
  id: string;
  org_id: string;
  book_id: string | null;
  storage_key: string;
  content_type: string | null;
  byte_size: number | null;
  sha256: string | null;
  created_by: string | null;
  created_at: string;
};

export interface MetadataStore {
  insert(record: BlobObjectRecord): Promise<void>;
  get(id: string): Promise<BlobObjectRecord | null>;
  delete(id: string): Promise<boolean>;
}

/** In-memory stand-in for lidb blob_object writes until liorm wire-up */
export class InMemoryMetadataStore implements MetadataStore {
  private rows = new Map<string, BlobObjectRecord>();

  async insert(record: BlobObjectRecord): Promise<void> {
    this.rows.set(record.id, record);
  }

  async get(id: string): Promise<BlobObjectRecord | null> {
    return this.rows.get(id) ?? null;
  }

  async delete(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }

  all(): BlobObjectRecord[] {
    return [...this.rows.values()];
  }
}

/** SQL for lidb blob_object insert (WP-050 metadata contract) */
export function insertBlobObjectSql(r: BlobObjectRecord): string {
  const esc = (s: string | null) => (s == null ? "NULL" : `'${s.replace(/'/g, "''")}'`);
  return `INSERT INTO blob_object (id, org_id, book_id, storage_key, content_type, byte_size, sha256, created_by)
VALUES (${esc(r.id)}::uuid, ${esc(r.org_id)}::uuid, ${r.book_id ? `${esc(r.book_id)}::uuid` : "NULL"}, ${esc(r.storage_key)}, ${esc(r.content_type)}, ${r.byte_size ?? "NULL"}, ${esc(r.sha256)}, ${r.created_by ? `${esc(r.created_by)}::uuid` : "NULL"});`;
}
