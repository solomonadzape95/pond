"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMIN_COOKIE,
  adminCookieOptions,
  createAdminSession,
  isAdminConfigured,
  verifyAdminPassword,
} from "@/lib/server/admin-auth";
import { clearRateLimit, clientIpFromHeaders, rateLimit } from "@/lib/server/rate-limit";

export async function loginAdmin(formData: FormData) {
  if (!isAdminConfigured()) {
    redirect("/admin/login?error=config");
  }

  const headerStore = await headers();
  const limitKey = `admin-login:${clientIpFromHeaders(headerStore)}`;
  const limit = rateLimit(limitKey, 5, 10 * 60 * 1000);

  if (!limit.ok) {
    redirect("/admin/login?error=locked");
  }

  const password = String(formData.get("password") ?? "");

  if (!verifyAdminPassword(password)) {
    redirect("/admin/login?error=invalid");
  }

  clearRateLimit(limitKey);

  const session = createAdminSession();
  if (!session) {
    redirect("/admin/login?error=config");
  }

  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE, session, adminCookieOptions());

  redirect("/admin");
}
