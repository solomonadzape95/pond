import { json, options } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public capability probe for the sign-in screen: which OAuth buttons are
 * usable in this deployment, and whether transactional email is configured.
 */
export const GET = async (): Promise<Response> => {
  // Lazy import keeps `next build` from opening the auth database at build time.
  const { buildSocialProviders, isEmailDeliveryConfigured } = await import("@/lib/server/auth");
  const providers = buildSocialProviders();
  return json({
    google: Boolean(providers.google),
    github: Boolean(providers.github),
    emailDelivery: isEmailDeliveryConfigured(),
  });
};

export const OPTIONS = () => options();
