# Troubleshooting

### `Can't reach database server at localhost:5432`
Postgres isn't running. `docker compose up -d db`, then `docker compose ps`. If port 5432 is taken by another Postgres, change the host port in `docker-compose.yml` (e.g. `"5433:5432"`) and in `DATABASE_URL`.

### `ZodError … BETTER_AUTH_SECRET` / `FILE_SIGNING_SECRET` on startup
`src/lib/env.ts` validates configuration at boot. Copy `.env.example` to `.env` and set both secrets (≥ 16 chars): `openssl rand -base64 32`.

### npm asks to approve install scripts / Prisma client missing
npm 11+ blocks install scripts unless approved. They're listed under `allowScripts` in `package.json`; if your npm still prompts, run `npm install-scripts approve prisma @prisma/engines esbuild`, then `npx prisma generate`.

### Reader shows grey shimmering pages forever
* Check the browser console for CSP errors. With `STORAGE_DRIVER=s3` the browser fetches PDFs from the storage origin; it is added to `connect-src` automatically from `S3_ENDPOINT` (or set `S3_PUBLIC_ORIGIN`).
* Check bucket CORS: allow `GET, HEAD, PUT` from your app origin and expose `Content-Range, Accept-Ranges, Content-Length, ETag` (pdf.js uses range requests).
* `public/pdfjs` missing → run `node scripts/copy-pdfjs-assets.mjs` (done automatically by `npm run dev`/`build`).

### Direct uploads fail with `BadDigest` or 403
* `BadDigest`: an S3 client configured with default flexible checksums signs an empty-body checksum into presigned URLs. Folio disables this (`requestChecksumCalculation: "WHEN_REQUIRED"`); make sure you're on the current code.
* 403: the presigned URL expired (30 min) or the bucket's CORS doesn't allow `PUT` from your origin.

### Uploads fail on Vercel with 413
Vercel functions accept at most 4.5 MB request bodies. Use the S3 driver (Supabase/S3) so `UPLOAD_MODE=auto` switches to presigned direct uploads.

### A book is stuck on "Processing"
Processing runs after the upload response. If the server restarted mid-way, it is re-queued automatically on the next boot (unless `SKIP_RECOVERY=1`). You can also use **Retry processing** on the book. Password-protected or corrupt PDFs fail with an explanatory message.

### "Newer progress on another device" banner
Two devices read the same book and the other one synced a newer position. Choose **Go to page X** to adopt it, or **Stay on page Y** to keep this device's position (it is then written on top). Continuing to read here for two or more pages counts as "stay". An outdated offline session is never allowed to overwrite newer progress silently.

### Progress didn't sync from my phone
The status indicator in the reader toolbar tells you: *Offline — changes saved locally* means it's queued in IndexedDB and will sync when online; *Synchronization failed — retrying* retries with backoff. Private-browsing modes may block IndexedDB; the localStorage mirror still keeps the latest position.

### Password reset email never arrives
Locally, open Mailpit at http://localhost:8025. In production set `SMTP_HOST/PORT/USER/PASSWORD` and `MAIL_FROM` with a verified sender. With no SMTP configured, the reset link is logged to the server console.

### Google button missing
It only appears when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. Redirect URI: `<BETTER_AUTH_URL>/api/auth/callback/google`.

### E2E tests fail to start
Run `npm run build` first (tests use `next start` on :3100) and install the browser once: `npx playwright install chromium`. Tests need Postgres running and `DATABASE_URL` set.

### Testing the S3 driver locally
```bash
docker compose --profile s3 up -d s3
```
Create the bucket with any S3 client (SeaweedFS accepts any credentials locally), e.g. AWS CLI:
```bash
aws --endpoint-url http://localhost:8333 s3 mb s3://folio-books
```
Then start the app with `STORAGE_DRIVER=s3 S3_BUCKET=folio-books S3_ENDPOINT=http://localhost:8333 S3_FORCE_PATH_STYLE=true S3_ACCESS_KEY_ID=any S3_SECRET_ACCESS_KEY=any`.

### Large scanned PDFs feel slow
Scanned pages are big images; pdf.js decodes them in a worker and Folio caps canvas size at 12 MP per page. Use "Fit to page" or a smaller zoom, and download the book for offline reading to avoid network range requests.
