import { toNextJsHandler } from "better-auth/next-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AuthHandlers = ReturnType<typeof toNextJsHandler>;

let handlers: Promise<AuthHandlers> | undefined;

/**
 * `auth.ts` opens the SQLite database when it is evaluated. Loading it inside
 * the request handler keeps `next build` from running migrations against the
 * build machine's filesystem; the module cache still guarantees one auth
 * instance per server process.
 */
const getHandlers = (): Promise<AuthHandlers> => {
  handlers ??= import("@/lib/server/auth").then(({ auth }) => toNextJsHandler(auth));
  return handlers;
};

export const GET = async (request: Request): Promise<Response> => (await getHandlers()).GET(request);

export const POST = async (request: Request): Promise<Response> => (await getHandlers()).POST(request);
