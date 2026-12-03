import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

/** Returns the server-verified identity used by the WebRTC signaling relay. */
export const getCallIdentity = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { authConfigured } = await import("@/lib/auth/verify.server");
    if (!authConfigured) {
      throw new Error("Secure account sign-in must be configured before live calls can be used.");
    }
    return { userId: context.userId };
  });
