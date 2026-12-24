import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Desktop packaging starts this self-contained server with Electron's bundled
  // Node runtime, so users do not need to install Node.js separately.
  output: "standalone",
};

export default nextConfig;
