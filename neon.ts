import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  preview: {
    // Browser origins allowed to open the Realtime WebSocket (add your Vercel domain).
    realtime: { allowedOrigins: ["http://localhost:3000", "http://localhost:3100"] },
  },
  auth: false,
  buckets: {
    // "private" is the default; use "public_read" for anonymous reads
    // Book PDFs + covers. Private: browsers only get short-lived presigned URLs.
    uploads: { access: "private" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
