import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import { clerkConfigured } from "@/lib/clerk";

type Handler = (request: NextRequest, event: NextFetchEvent) => unknown;

let cached: Handler | null | undefined;

function handler(): Handler | null {
  if (cached === undefined) {
    // Built lazily so a deployment without keys never touches Clerk at all.
    cached = clerkConfigured()
      ? (clerkMiddleware() as unknown as Handler)
      : null;
  }
  return cached;
}

/** Clerk needs a hop on every request to put the session where `auth()` can read it. */
export default function proxy(request: NextRequest, event: NextFetchEvent) {
  const run = handler();
  if (!run) return NextResponse.next();
  return run(request, event);
}

export const config = {
  matcher: [
    // Everything except Next internals and static files.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
