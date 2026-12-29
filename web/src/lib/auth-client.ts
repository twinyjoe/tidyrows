import { createAuthClient } from "better-auth/react";

/**
 * For login forms. They call /api/auth from the browser, because Better Auth
 * limits repeated tries there but not in calls made on the server.
 */
export const authClient = createAuthClient();
