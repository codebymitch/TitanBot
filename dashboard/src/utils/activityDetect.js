export function isDiscordIframeContext() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  if (params.has("frame_id") || params.has("instance_id")) return true;
  if (window.location.hostname.endsWith(".discordsays.com")) return true;
  return false;
}

export function isActivityRoute() {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/activity") return true;
  return isDiscordIframeContext();
}
