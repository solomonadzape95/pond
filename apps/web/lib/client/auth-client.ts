import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/**
 * Browser-side Better Auth client.
 *
 * `baseURL` is intentionally omitted so the client calls `/api/auth` on the
 * current origin. That keeps localhost, previews, and production on the same
 * code path and requires no public build-time URL.
 */
export const authClient = createAuthClient({
  plugins: [passkeyClient()],
});

/** The full Better Auth session payload (`{ user, session }`) or null. */
export type AuthSession = typeof authClient.$Infer.Session;

/**
 * Typed React hook wrapper. Consumers get `data`, `isPending`, and `refetch`
 * from Better Auth without importing the client directly.
 */
export const useSession = () => authClient.useSession();
