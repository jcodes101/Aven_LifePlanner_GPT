// Build-time settings for the browser bundle. VITE_AVEN_API_URL is a public
// URL (never a secret); API keys live only on the Aven API server.
export const runtimeConfig = {
  apiBaseUrl: (import.meta.env.VITE_AVEN_API_URL ?? "").trim().replace(/\/+$/, ""),
  isDevelopment: import.meta.env.DEV,
};

// Paste a hosted recording URL here, or place the reviewed clip in public/demo.mp4.
export const DEMO_VIDEO_URL = "";
export const demoVideoUrl = DEMO_VIDEO_URL ||
  (import.meta.env.AVEN_HAS_DEMO ? `${import.meta.env.BASE_URL}demo.mp4` : "");
