import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMIN_COOKIE,
  isAdminConfigured,
  verifyAdminSession,
} from "@/lib/server/admin-auth";
import { loginAdmin } from "./actions";
import styles from "./login.module.css";

export const metadata: Metadata = {
  title: "pond — admin",
  description: "Admin sign in.",
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{ error?: string }>;
};

export default async function AdminLoginPage({ searchParams }: Props) {
  const cookieStore = await cookies();

  if (verifyAdminSession(cookieStore.get(ADMIN_COOKIE)?.value)) {
    redirect("/admin");
  }

  const params = await searchParams;
  const configured = isAdminConfigured();
  const invalid = params.error === "invalid";
  const locked = params.error === "locked";

  return (
    <main className={styles.page}>
      <form action={loginAdmin} className={styles.panel}>
        <p className={styles.kicker}>pond / admin</p>
        <h1 className={styles.title}>Sign in</h1>
        <p className={styles.copy}>Protected by the shared admin password.</p>

        {!configured ? (
          <p className={styles.error} role="alert">
            Admin is not configured. Set ADMIN_PASSWORD on the server.
          </p>
        ) : null}

        {invalid ? (
          <p className={styles.error} role="alert">
            Wrong password. Try again.
          </p>
        ) : null}

        {locked ? (
          <p className={styles.error} role="alert">
            Too many attempts. Wait ten minutes and try again.
          </p>
        ) : null}

        <label className={styles.label} htmlFor="admin-password">
          Password
        </label>
        <input
          className={styles.input}
          id="admin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          disabled={!configured}
        />

        <button
          className={`wall-button wall-button--primary ${styles.submit}`}
          type="submit"
          disabled={!configured}
        >
          Enter
        </button>

        <Link className={styles.back} href="/">
          ← back to pond
        </Link>
      </form>
    </main>
  );
}
