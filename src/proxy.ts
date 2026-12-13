// Request interception (Next 16 renamed middleware → proxy). Gates every page and API
// route behind the single-user session cookie. Route handlers stay the real boundary
// for writes; this is the coarse gate.
import { NextResponse, type NextRequest } from "next/server";
import { authDisabled, SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

const PUBLIC_PATHS = ["/login", "/api/login", "/api/logout"];
const isPublic = (path: string) => PUBLIC_PATHS.includes(path) || path.startsWith("/api/cron/");

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (authDisabled()) return NextResponse.next();

  const authed = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (authed && pathname === "/login") return NextResponse.redirect(new URL("/", request.url));
  if (authed || isPublic(pathname)) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: [
    // Everything except build assets, metadata files, the manifest, icons and other static files.
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|manifest\\.json|sw\\.js|robots\\.txt|sitemap\\.xml|icons/|icon|apple-icon|apple-touch-icon|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?|txt|xml|webmanifest)$).*)",
  ],
};
