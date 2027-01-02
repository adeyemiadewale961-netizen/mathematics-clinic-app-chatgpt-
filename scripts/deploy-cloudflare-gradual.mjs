import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const workerName = "mathematics-clinic-app-chatgpt";
const command = (args, options = {}) => {
  const result = spawnSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`wrangler ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
};
const parseJson = (raw, label) => {
  try { return JSON.parse(raw); }
  catch { throw new Error(`Could not parse Wrangler ${label} JSON: ${raw.slice(0, 1200)}`); }
};
const collectActiveVersions = (value, found = []) => {
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    for (const item of value) collectActiveVersions(item, found);
    return found;
  }
  const id = value.version_id ?? value.versionId ?? value.id;
  const percentage = value.percentage ?? value.traffic_percentage ?? value.trafficPercentage;
  if (typeof id === "string" && typeof percentage === "number" && percentage > 0) {
    found.push({ id, percentage });
  }
  for (const child of Object.values(value)) collectActiveVersions(child, found);
  return found;
};

const tempDir = mkdtempSync(join(tmpdir(), "mc-wrangler-"));
const outputFile = join(tempDir, "upload-output.jsonl");
let previousVersion = null;
let newVersion = null;
let canaryStarted = false;
let completed = false;

const rollback = () => {
  if (!canaryStarted || !previousVersion || completed) return;
  console.error(`Rollout failed. Restoring stable version ${previousVersion} to 100%.`);
  const result = spawnSync("npx", ["wrangler", "versions", "deploy", `${previousVersion}@100%`, "--name", workerName, "--yes", "--message", "Automatic rollback after failed Mathematics Clinic rollout"], { stdio: "inherit", env: process.env });
  canaryStarted = false;
  if (result.status !== 0) console.error("AUTOMATIC ROLLBACK FAILED. Restore the last stable deployment from Cloudflare Workers > Deployments immediately.");
};
process.on("exit", () => { if (!completed) rollback(); rmSync(tempDir, { recursive: true, force: true }); });

try {
  const statusRaw = command(["deployments", "status", "--json", "--name", workerName]);
  const status = parseJson(statusRaw, "deployment status");
  const active = collectActiveVersions(status).sort((a, b) => b.percentage - a.percentage);
  previousVersion = active[0]?.id ?? null;
  if (!previousVersion) {
    throw new Error("Could not identify the currently active production version from Wrangler deployment status. Refusing to replace production traffic without a known rollback target.");
  }

  process.env.WRANGLER_OUTPUT_FILE_PATH = outputFile;
  command(["versions", "upload", "--name", workerName, "--message", `Mathematics Clinic canary ${process.env.GITHUB_SHA ?? randomUUID()}`, "--tag", `mc-${(process.env.GITHUB_SHA ?? randomUUID()).slice(0, 12)}`]);
  const uploadRecords = readFileSync(outputFile, "utf8").split(/\r?\n/).filter(Boolean).map(line => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
  newVersion = uploadRecords.find(record => record.type === "version-upload" && record.version_id)?.version_id;
  if (!newVersion) throw new Error("Wrangler upload succeeded but did not return a version ID; production traffic was not changed.");

  if (!previousVersion) {
    console.log("No existing active version was detected; performing the first 100% deployment.");
    command(["versions", "deploy", `${newVersion}@100%`, "--name", workerName, "--yes", "--message", "Initial Mathematics Clinic versioned deployment"]);
    completed = true;
  } else {
    if (previousVersion === newVersion) throw new Error("New and active version IDs unexpectedly match.");
    const discoverWorkersDevUrl = async () => {
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
      const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
      if (!accountId || !token) throw new Error("Cloudflare account credentials are unavailable; cannot verify the production URL.");
      const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/subdomain`, {
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
      const payload = await response.json().catch(() => ({}));
      const subdomain = payload?.result?.subdomain;
      if (!response.ok || payload?.success !== true || typeof subdomain !== "string" || !subdomain) {
        throw new Error("Could not retrieve the Cloudflare workers.dev subdomain; refusing an unverified production rollout.");
      }
      return `https://${workerName}.${subdomain}.workers.dev`;
    };
    const smokeUrl = process.env.MC_PRODUCTION_URL?.trim() || await discoverWorkersDevUrl();
    console.log(`Mathematics Clinic production URL: ${smokeUrl}`);
    const smokeCheck = async (stage) => {
      const requestOptions = { redirect: "follow", signal: AbortSignal.timeout(20_000), headers: { "cache-control": "no-cache" } };
      const [appResponse, manifestResponse, workerResponse] = await Promise.all([
        fetch(smokeUrl, requestOptions),
        fetch(new URL("manifest.webmanifest", smokeUrl.endsWith("/") ? smokeUrl : smokeUrl + "/"), requestOptions),
        fetch(new URL("sw.js", smokeUrl.endsWith("/") ? smokeUrl : smokeUrl + "/"), requestOptions),
      ]);
      if (!appResponse.ok) throw new Error(`Production app smoke check failed at ${stage}%: HTTP ${appResponse.status} from ${smokeUrl}`);
      const html = await appResponse.text();
      if (!html.includes("<html") || html.length < 500) throw new Error(`Production app returned an invalid HTML shell at ${stage}%.`);
      if (!manifestResponse.ok) throw new Error(`PWA manifest check failed at ${stage}%: HTTP ${manifestResponse.status}.`);
      const manifest = await manifestResponse.json();
      if (manifest.display !== "standalone" || !manifest.start_url) throw new Error(`PWA manifest is invalid at ${stage}%.`);
      if (!workerResponse.ok || !(await workerResponse.text()).includes("CACHE_PREFIX")) throw new Error(`PWA service worker check failed at ${stage}%.`);
      console.log(`Production app and PWA smoke checks passed at ${stage}% (HTTP ${appResponse.status}): ${smokeUrl}`);
      await new Promise(resolve => setTimeout(resolve, 30_000));
    };

    for (const percentage of [5, 25, 50]) {
      canaryStarted = true;
      command(["versions", "deploy", `${newVersion}@${percentage}%`, `${previousVersion}@${100 - percentage}%`, "--name", workerName, "--yes", "--message", `Mathematics Clinic gradual rollout: ${percentage}% new version`]);
      await smokeCheck(percentage);
    }
    command(["versions", "deploy", `${newVersion}@100%`, "--name", workerName, "--yes", "--message", "Mathematics Clinic gradual rollout complete"]);
    completed = true;
    console.log(`Successfully promoted ${newVersion} to 100% traffic.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  rollback();
  process.exitCode = 1;
} finally {
  completed = completed || process.exitCode === 0;
  rmSync(tempDir, { recursive: true, force: true });
}
