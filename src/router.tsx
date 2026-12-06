import { createHashHistory, createRouter } from "@tanstack/react-router";
import { AppErrorComponent } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { routeTree } from "./routeTree.gen";

/**
 * AppMint/WebView may load the SPA from a local asset URL such as
 * file:///.../index.html or https://appassets.androidplatform.net/assets/index.html.
 * In those environments pathname is the packaged file path, not an app route.
 * Hash routing keeps the app route at #/ while leaving the asset URL intact.
 */
function localWebViewHistory() {
  if (typeof window === "undefined") return undefined;
  const { protocol, hostname, pathname } = window.location;
  const localAssetDocument =
    protocol === "file:" ||
    hostname === "appassets.androidplatform.net" ||
    /(?:^|\/)index\.html$/i.test(pathname);
  const pagesSubpath = import.meta.env.BASE_URL.startsWith("/") && import.meta.env.BASE_URL !== "/";\n  return localAssetDocument || pagesSubpath ? createHashHistory({ window }) : undefined;
}

export function getRouter() {
  return createRouter({
    routeTree,
    history: localWebViewHistory(),
    rewrite: previewPathRewrite(),
    defaultErrorComponent: AppErrorComponent,
  });
}
