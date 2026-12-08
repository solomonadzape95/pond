import { revokeDeviceToken } from "@/lib/server/devices";
import { handle, json, noContent, options, tooManyRequests, unauthorized } from "@/lib/server/http";
import { DEVICE_TOKEN_PREFIX, getBearerToken, resolvePrincipal } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

/** The calling device, identified by its own bearer token. */
const currentDevice = async (request: Request) => {
  const token = getBearerToken(request);
  if (!token?.startsWith(DEVICE_TOKEN_PREFIX)) return null;
  const principal = await resolvePrincipal(request);
  return principal?.kind === "device" ? principal : null;
};

/** Lets a connected device check that its token is still valid. */
export const GET = (request: Request) =>
  handle(async () => {
    const device = await currentDevice(request);
    if (!device) return unauthorized();
    return json({ id: device.tokenId, boardId: device.boardId });
  });

/** Lets a device revoke its own token when the user disconnects it. */
export const DELETE = (request: Request) =>
  handle(async () => {
    const ip = clientIp(request);
    const limit = rateLimit(`device-self-revoke:${ip}`, 30, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);
    const device = await currentDevice(request);
    if (!device) return unauthorized();
    revokeDeviceToken(device.userId, device.tokenId, { ip });
    return noContent();
  });

export const OPTIONS = () => options();
