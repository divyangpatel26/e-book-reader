import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Folio — Digital Book Reader",
    short_name: "Folio",
    description: "Your personal library. Read PDFs beautifully and resume exactly where you left off.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f8f5f0",
    theme_color: "#7a2e22",
    orientation: "any",
    categories: ["books", "education", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    shortcuts: [
      { name: "Continue reading", url: "/dashboard" },
      { name: "Library", url: "/library" },
    ],
  };
}
