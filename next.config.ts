import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Pinned so builds don't depend on lockfiles in ancestor directories.
  turbopack: {
    root: projectRoot,
  },
};

export default nextConfig;
