import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

function forgeEngineOrigin(): string | null {
  const configured = process.env.FORGE_ENGINE_ORIGIN;
  if (!configured) return null;
  const origin = new URL(configured);
  if (origin.protocol !== "https:" || origin.origin !== configured) {
    throw new Error("FORGE_ENGINE_ORIGIN must be an HTTPS origin without a path");
  }
  return origin.origin;
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: repositoryRoot,
  turbopack: {
    root: repositoryRoot,
  },
  async rewrites() {
    const origin = forgeEngineOrigin();
    return origin ? [
      {
        source: "/api/forge_runtime",
        destination: `${origin}/api/forge_runtime`,
      },
      {
        source: "/api/mirror_runtime",
        destination: `${origin}/api/mirror_runtime`,
      },
    ] : [];
  },
};

export default nextConfig;
