import { supabase } from "@/lib/auth/supabase-client";

type OneSignalApi = {
  init: (options: { appId: string }) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  Slidedown?: { promptPush: () => Promise<void> };
};
declare global {
  interface Window {
    OneSignalDeferred?: Array<(sdk: OneSignalApi) => void | Promise<void>>;
  }
}
let initialization: Promise<OneSignalApi | null> | null = null;

async function loadOneSignal(): Promise<OneSignalApi | null> {
  if (typeof window === "undefined" || !supabase) return null;
  if (!initialization) {
    initialization = (async () => {
      const { data, error } = await supabase.functions.invoke("clinic-workflows", { body: { action: "onesignal_config" } });
      if (error || !data?.enabled || typeof data.app_id !== "string") return null;
      window.OneSignalDeferred = window.OneSignalDeferred ?? [];
      const loaded = new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>('script[data-onesignal-sdk="true"]');
        if (existing) {
          if (existing.dataset.loaded === "true") resolve();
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
        script.onload = () => { script.dataset.loaded = "true"; resolve(); };
        script.onerror = () => reject(new Error("OneSignal SDK could not be loaded."));
        document.head.appendChild(script);
      });
      await loaded;
      return await new Promise<OneSignalApi>((resolve, reject) => {
        window.OneSignalDeferred?.push(async (sdk) => {
          try {
            await sdk.init({ appId: data.app_id });
            resolve(sdk);
          } catch (error) {
            reject(error);
          }
        });
      });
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
