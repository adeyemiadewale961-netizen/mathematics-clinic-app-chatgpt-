import { useEffect, useState } from "react";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { supabase } from "@/lib/auth/supabase-client";
import appCss from "../styles.css?url";

const APP_NAME = "Mathematics Clinic";
function DirectorReturnRecovery() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let live = true;
    if (!supabase) return;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return;
      const { data: status } = await supabase.functions.invoke("director-account-switch", {
        body: { action: "restore_status" },
      });
      if (live && status?.ok && status.can_restore) setVisible(true);
    })().catch(() => undefined);
    return () => { live = false; };
  }, []);
  const restore = async () => {
    if (!supabase || busy) return;
    setBusy(true); setMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("director-account-switch", {
        body: { action: "restore" },
      });
      if (error || !data?.ok || !data.hashed_token) {
        throw new Error(data?.error || "Director account recovery could not be completed.");
      }
      const verified = await supabase.auth.verifyOtp({ token_hash: data.hashed_token, type: "magiclink" });
      if (verified.error) throw new Error("The Director return link could not be verified. Please sign in with the Director Clinic ID and PIN.");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Director account recovery failed.");
      setBusy(false);
    }
  };
  if (!visible) return null;
  return (
    <div className="fixed inset-x-3 top-3 z-[100] mx-auto max-w-lg rounded-2xl border border-amber-400 bg-card p-3 shadow-2xl" role="status">
      <p className="text-sm font-bold text-navy">Director testing session detected</p>
      <p className="mt-1 text-xs leading-5 text-muted">You refreshed while using an account opened by the Global Director. Return to your Director account without entering the Director PIN again.</p>
      {message ? <p className="mt-2 text-xs text-red-700" role="alert">{message}</p> : null}
      <button type="button" disabled={busy} onClick={() => void restore()} className="mt-2 w-full rounded-xl bg-clinic px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
        {busy ? "Restoring Director account…" : "Return to Director"}
      </button>
    </div>
  );
}


export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" },
      { title: APP_NAME },
      { name: "description", content: "Mathematics Clinic refreshes memory, builds mastery, and challenges learners across three academic levels." },
      { name: "theme-color", content: "#0c2461" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "icons/mathematics-clinic-logo.svg" },
      { rel: "manifest", href: "manifest.webmanifest" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  component: function RootComponent() {
    useEffect(() => {
      if (typeof window === "undefined" || !("serviceWorker" in navigator) || window.location.protocol === "file:" || window.location.hostname === "appassets.androidplatform.net") return;
      const base = new URL(import.meta.env.BASE_URL, window.location.href);
      if (base.origin !== window.location.origin) return;
      void navigator.serviceWorker.register(new URL("sw.js", base), { scope: base.pathname }).catch(() => {
        // AppMint's packaged WebView assets are already local; unsupported SW environments remain usable.
      });
    }, []);
    useEffect(() => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      let lastHeight = viewport.height;
      const keepFocusedFieldVisible = () => {
        const nextHeight = viewport.height;
        const keyboardOpened = nextHeight < lastHeight - 80;
        lastHeight = nextHeight;
        if (!keyboardOpened) return;
        requestAnimationFrame(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement && active.matches("input, textarea, select, [contenteditable='true'], [contenteditable='']")) {
            active.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
          }
        });
      };
      viewport.addEventListener("resize", keepFocusedFieldVisible);
      viewport.addEventListener("scroll", keepFocusedFieldVisible);
      return () => {
        viewport.removeEventListener("resize", keepFocusedFieldVisible);
        viewport.removeEventListener("scroll", keepFocusedFieldVisible);
      };
    }, []);
    return (
    <html lang="en" data-theme="soft" data-size="md" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
    );
  },
});
