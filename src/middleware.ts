import { NextResponse, NextRequest, type NextFetchEvent } from "next/server";
import { publicHostFor, hostSeenByServer } from "@/server/public-host";

const publicPaths = [
  /^\/$/,
  /^\/preview(?:\/|$)/,
  /^\/sign-in(?:\/|$)/,
  /^\/sign-up(?:\/|$)/,
  /^\/api\/health$/,
  /^\/api\/preview\/ask$/,
  /^\/api\/stripe\/webhook$/,
];

function configured(): boolean {
  return Boolean(process.env.CLERK_SECRET_KEY && process.env.CLERK_PUBLISHABLE_KEY);
}

export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  const path = req.nextUrl.pathname;
  const isPublic = publicPaths.some((pattern) => pattern.test(path));
  if (!configured()) {
    if (!isPublic && (path.startsWith("/app") || path.startsWith("/api"))) {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      url.searchParams.set("notice", "auth");
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = process.env.CLERK_PUBLISHABLE_KEY;
  }
  const { clerkMiddleware, createRouteMatcher } = await import("@clerk/nextjs/server");
  const isPublicRoute = createRouteMatcher([
    "/",
    "/preview(.*)",
    "/sign-in(.*)",
    "/sign-up(.*)",
    "/api/health",
    "/api/preview/ask",
    "/api/stripe/webhook",
  ]);
  const handler = clerkMiddleware(async (session, request) => {
    if (!isPublicRoute(request)) await session.protect();
  });
  return handler(requestOnPublicHost(req), event);
}

function requestOnPublicHost(req: NextRequest): NextRequest {
  const replacement = publicHostFor(hostSeenByServer(req.headers.get("x-forwarded-host"), req.headers.get("host")));
  if (!replacement) return req;
  const headers = new Headers(req.headers);
  headers.set("x-forwarded-host", replacement);
  headers.set("x-forwarded-proto", "https");
  const url = req.nextUrl.clone();
  url.protocol = "https:";
  url.host = replacement;
  return new NextRequest(url, {
    method: req.method,
    headers,
    body: req.body,
    duplex: "half",
  });
}

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)"],
};
