# li-blob-service

Object storage for li-books receipts and documents.

## Role

- Presigned upload / download / delete
- Writes `blob_object` metadata in lidb
- MinIO or Supabase Storage backend (k8s deployment in WP-050)

## Dev

```bash
npm install
npm test
```
