import type { NextConfig } from "next";

// Set only by the browser tests, which run next to your own server.
const distDir = process.env.NEXT_DIST_DIR;

const nextConfig: NextConfig = {
  // Project instructions for AI tools live in the root CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Next.js adds the build folder to the TypeScript settings it uses. A file of
  // its own keeps that out of tsconfig.json.
  ...(distDir && {
    distDir,
    typescript: { tsconfigPath: "tsconfig.e2e.json" },
  }),
};

export default nextConfig;
