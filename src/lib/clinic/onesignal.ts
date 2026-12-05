import { supabase } from "@/lib/auth/supabase-client";

type OneSignalApi = {
  init: (options: { appId: string; serviceWorkerPath?: string }) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  Slidedown?: { promptPush: () => Promise<void> };
};
declare global {
  interface Window {
    OneSignal?: OneSignalApi;
    OneSignalDeferred?: Array<(sdk: OneSignalApi) => void>;
  }
}
let initialization: Promise<OneSignalApi | null> | null = null;

async function loadOneSignal(): Promise<OneSignalApi | null> {
  if (typeof window === "undefined" || !supabase) return null;
  if (window.OneSignal) return window.OneSignal;
  if (!initialization) {
    initialization = (async () => {
      const { data, error } = await supabase.functions.invoke("clinic-workflows", { body: { action: "onesignal_config" } });
      if (error || !data?.enabled || typeof data.app_id !== "string") return null;
      await new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>('script[data-onesignal-sdk="true"]');
        if (existing) {
          if (window.OneSignal) resolve();
          else {
            existing.addEventListener("load", () => resolve(), { once: true });
            existing.addEventListener("error", () => reject(new Error("OneSignal SDK could not be loaded.")), { once: true });
          }
          return;
        }
        const script = document.createElement("script");
        script.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
        script.defer = true;
        script.dataset.onesignalSdk = "true";
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("OneSignal SDK could not be loaded."));
        document.head.appendChild(script);
      });
      const sdk = window.OneSignal;
      if (!sdk) return null;
      await sdk.init({ appId: data.app_id });
      return sdk;
    })().catch(() => null);
  }
  return initialization;
}

export async function registerOneSignalIdentity(userId: string): Promise<boolean> {
  const sdk = await loadOneSignal();
  if (!sdk) return false;
  await sdk.login(userId);
  return true;
}

export async function promptOneSignalPermission(): Promise<boolean> {
  const sdk = await loadOneSignal();
  if (!sdk?.Slidedown) return false;
  await sdk.Slidedown.promptPush();
  return true;
}
