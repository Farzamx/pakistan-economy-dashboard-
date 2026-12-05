/**
 * The caller's address, for rate limiting. Vercel sets x-forwarded-for to "client, proxy1, …" and the first entry is the client. A missing header falls back
 * to one shared constant, so such requests are limited together instead of escaping the limit.
 */
export function clientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}
