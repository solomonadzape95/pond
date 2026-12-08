import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";
import { DEFAULT_APP_NAME } from "@/lib/app-name";
import { ResetPasswordForm } from "./reset-password-form";
import styles from "./reset-password.module.css";

export const metadata: Metadata = {
  title: `${DEFAULT_APP_NAME} — reset password`,
  description: "Choose a new password for your pond account.",
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{
    token?: string | string[];
    error?: string | string[];
  }>;
};

const firstValue = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
};

export default async function ResetPasswordPage({ searchParams }: Props) {
  const params = await searchParams;
  const token = firstValue(params.token);
  const invalidToken = firstValue(params.error) === "INVALID_TOKEN";

  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.brand}>
          <BrandMark size={20} className={styles.mark} />
          <span className={styles.brandName}>{DEFAULT_APP_NAME}</span>
        </div>

        <ResetPasswordForm token={token} invalidToken={invalidToken} />
      </section>
    </main>
  );
}
