import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/features/auth/login-form";
import { getOwnerSession } from "@/server/auth/guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Evanthe Space · 登录",
  robots: { index: false, follow: false },
};

export default async function LoginPage() {
  const session = await getOwnerSession();
  if (session) {
    redirect("/");
  }
  return <LoginForm />;
}
