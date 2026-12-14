"use client";

import { Lock, Moon, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

function BrandMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32" fill="none">
      <ellipse
        cx="16"
        cy="16"
        rx="13.2"
        ry="5.8"
        transform="rotate(-26 16 16)"
        stroke="var(--home)"
        strokeWidth="1.45"
      />
      <path
        d="M16 5.2L17.5 14.5L26.8 16L17.5 17.5L16 26.8L14.5 17.5L5.2 16L14.5 14.5Z"
        fill="var(--ink)"
      />
      <circle cx="24.8" cy="9.6" r="1.9" fill="var(--home)" />
    </svg>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [passphrase, setPassphrase] = useState("");
  const [dark, setDark] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passphrase || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error || "口令无效或无法登录");
        return;
      }
      setPassphrase("");
      router.replace("/");
      router.refresh();
    } catch {
      setError("无法连接到本地服务，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-shell login-shell" data-theme={dark ? "night" : "day"}>
      <div className="login-top">
        <button
          type="button"
          className="theme-btn"
          aria-label={dark ? "切换浅色" : "切换深色"}
          onClick={() => setDark(!dark)}
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>

      <main className="login-main">
        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-brand">
            <span className="login-emblem" aria-hidden="true">
              <BrandMark />
            </span>
            <div>
              <div className="kicker">PERSONAL DIGITAL UNIVERSE · EST. 2026</div>
              <h1 id="login-heading" className="login-title">
                <em>Evanthe</em> Space
              </h1>
            </div>
          </div>

          <p className="login-sub">
            私人单人空间，不开放公开注册。请输入在主机终端初始化的所有者口令以进入正式首页。
          </p>

          <form className="login-form" onSubmit={onSubmit}>
            <label className="login-field">
              <span>所有者口令</span>
              <input
                type="password"
                name="passphrase"
                aria-label="所有者口令"
                autoComplete="current-password"
                value={passphrase}
                disabled={submitting}
                placeholder="输入所有者口令"
                onChange={(e) => setPassphrase(e.target.value)}
                required
              />
            </label>

            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="go login-submit"
              disabled={submitting || !passphrase}
            >
              <Lock size={15} aria-hidden="true" />
              {submitting ? "验证中…" : "进入空间"}
            </button>
          </form>

          <p className="login-foot">
            首次使用或忘记口令，请在受控主机终端运行 <code>npm run cli -- init-owner</code> 或{" "}
            <code>reset-password</code>。
          </p>
        </section>
      </main>
    </div>
  );
}
