/**
 * v0's preview pane shows the app in an iframe on v0.app while the app itself lives on
 * *.v0.build, so every cookie is third-party there and browsers drop SameSite=Lax cookies,
 * which breaks sign-in (the NextAuth CSRF cookie never comes back). On those sandbox hosts
 * only, NextAuth's Set-Cookie headers are rewritten to SameSite=None; Secure; Partitioned
 * (CHIPS: the cookie is only sent when embedded under the same top-level site, v0.app).
 * Production domains and *.vercel.app are never touched.
 */
const SANDBOX_HOST_SUFFIXES = [".v0.build", ".vercel.run"];

export function isSandboxHost(host: string | null): boolean {
  if (!host) return false;
  const name = host.split(":")[0]?.toLowerCase() ?? "";
  return SANDBOX_HOST_SUFFIXES.some((suffix) => name.endsWith(suffix) && name.length > suffix.length);
}

function toPartitioned(cookie: string): string {
  const base = cookie
    .replace(/;\s*SameSite=[^;]*/gi, "")
    .replace(/;\s*Secure/gi, "")
    .replace(/;\s*Partitioned/gi, "");
  return `${base}; Secure; SameSite=None; Partitioned`;
}

type RouteHandler<Ctx> = (req: Request, ctx: Ctx) => Promise<Response> | Response;

/** Wraps a NextAuth route handler so sandbox hosts get cross-site-safe (partitioned) cookies. */
export function withSandboxCookies<Ctx>(handler: RouteHandler<Ctx>): RouteHandler<Ctx> {
  return async (req, ctx) => {
    const res = await handler(req, ctx);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (!isSandboxHost(host)) return res;
    const cookies = res.headers.getSetCookie();
    if (cookies.length === 0) return res;
    const headers = new Headers(res.headers);
    headers.delete("set-cookie");
    for (const cookie of cookies) headers.append("set-cookie", toPartitioned(cookie));
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
}

interface PagesReq {
  headers: Record<string, string | string[] | undefined>;
}
interface PagesRes {
  setHeader(name: string, value: number | string | readonly string[]): unknown;
}

/** Pages Router flavour of {@link withSandboxCookies}: rewrites Set-Cookie values as they are written to `res`. */
export function withSandboxCookiesPages<Req extends PagesReq, Res extends PagesRes, R>(
  handler: (req: Req, res: Res) => R,
): (req: Req, res: Res) => R {
  return (req, res) => {
    const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
    const host = pick(req.headers["x-forwarded-host"]) ?? pick(req.headers.host);
    if (isSandboxHost(host)) {
      const original = res.setHeader.bind(res);
      res.setHeader = (name: string, value: number | string | readonly string[]) => {
        if (name.toLowerCase() !== "set-cookie") return original(name, value);
        const cookies = typeof value === "string" ? [value] : Array.isArray(value) ? value : null;
        return original(name, cookies ? cookies.map(toPartitioned) : value);
      };
    }
    return handler(req, res);
  };
}
