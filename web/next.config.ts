import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Project instructions for AI tools live in the root CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
