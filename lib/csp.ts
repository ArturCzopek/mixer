/**
 * Content-Security-Policy for pages (security audit 2026-12-22). Scripts run only from our origin or
 * with this request's nonce; `wasm-unsafe-eval` is for the demo parser. Styles stay inline-friendly:
 * React and next/image render style attributes. Dev needs eval for React's debugging.
 */
export function contentSecurityPolicy(
  nonce: string,
  { supabaseUrl, dev }: { supabaseUrl?: string; dev: boolean },
): string {
  const realtime = supabaseUrl
    ? ` ${new URL(supabaseUrl).origin} ${new URL(supabaseUrl).origin.replace(/^http/, "ws")}`
    : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.steamstatic.com",
    "font-src 'self' data:",
    `connect-src 'self'${realtime}${dev ? " ws:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
