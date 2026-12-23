import { useEffect } from "react";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import appCss from "../styles.css?url";

const APP_NAME = "Mathematics Clinic";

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
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/icons/mathematics-clinic-512.png" },
      { rel: "apple-touch-icon", sizes: "512x512", href: "/icons/mathematics-clinic-512.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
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
