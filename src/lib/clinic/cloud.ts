import type { DriveVault, Person } from "./types";

export function pickVault(vaults: DriveVault[], sizeMb: number): DriveVault | null {
  const open = vaults.filter((v) => v.quotaMb - v.usedMb >= sizeMb);
  open.sort((a, b) => a.usedMb / Math.max(1, a.quotaMb) - b.usedMb / Math.max(1, b.quotaMb));
  return open[0] ?? null;
}

export function compactId(id: string) {
  return id.replace(/\s+/g, "").toUpperCase();
}

export function nextId(prefix: string, people: Person[]) {
  const nums = people.map((person) => {
    const code = compactId(person.id);
    if (!code.startsWith(prefix)) return 0;
    const value = Number(code.slice(prefix.length));
    return Number.isFinite(value) ? value : 0;
  });
  const next = Math.max(0, ...nums) + 1;
  return `${prefix}${next < 100 ? String(next).padStart(2, "0") : String(next)}`;
}

export async function digestPin(pin: string) {
  const data = new TextEncoder().encode(`mats|${pin}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Cloud profile sync is intentionally not exposed from the browser. Supabase
 * PostgreSQL writes must go through authenticated server functions that verify
 * identity, role, branch scope, and server-owned balances before accepting data.
 * This placeholder remains fail-closed until those server functions exist.
 */
export async function pushProfile(_person: Person, _activeTest: boolean) {
  return {
    ok: false,
    message:
      "Supabase is selected as the database backend, but secure profile sync is not active yet. Authenticated server-side authorization must be implemented first.",
  };
}

export async function sendToDrive(vault: DriveVault, payload: { name: string; dataUrl: string; folderId: string }) {
  if (!vault.uploadUrl) {
    return { ok: false, message: "This vault has a folder id but no upload URL yet." };
  }
  try {
    const res = await fetch(vault.uploadUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false, message: `Drive vault refused the file (${res.status}).` };
    const json = (await res.json()) as { url?: string };
    if (!json.url) return { ok: false, message: "Drive vault answered without a stream URL." };
    return { ok: true, url: json.url, message: "Transferred. Device cache can be flushed." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Drive upload failed." };
  }
}
