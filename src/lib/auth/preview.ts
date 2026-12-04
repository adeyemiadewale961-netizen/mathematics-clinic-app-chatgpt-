/**
 * Legacy Grok preview OAuth configuration.
 *
 * The former shared preview client secret was committed to source control and
 * must be treated as compromised. It has been removed from the working tree.
 * This legacy auth path is scheduled for replacement by Supabase Auth; do not
 * restore or reuse the old credential. Remove this module when Better Auth and
 * its remaining imports are migrated.
 */
export const PREVIEW_CLIENT_ID = "";
export const PREVIEW_CLIENT_SECRET = "";

/** Legacy issuer retained temporarily for the not-yet-migrated auth module. */
export const GROK_ISSUER_DEFAULT = "https://auth.grok.me";

/** Legacy allowlist retained temporarily until the popup flow is removed. */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;
