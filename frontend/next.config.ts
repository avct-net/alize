import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  images: {
    unoptimized: true,
  },
  webpack: (config, { dev }) => {
    if (dev) {
      const existingIgnored = config.watchOptions?.ignored;
      if (existingIgnored instanceof RegExp) {
        config.watchOptions = {
          ...config.watchOptions,
          ignored: new RegExp(
            `(?:${existingIgnored.source})|(?:^|[/\\\\])data(?:[/\\\\]|$)`,
            existingIgnored.flags,
          ),
        };
      } else if (Array.isArray(existingIgnored)) {
        const stringGlobs = existingIgnored.filter(
          (item): item is string => typeof item === "string" && item.length > 0,
        );
        config.watchOptions = {
          ...config.watchOptions,
          ignored: [...stringGlobs, "**/data/**"],
        };
      } else if (typeof existingIgnored === "string" && existingIgnored.length > 0) {
        config.watchOptions = {
          ...config.watchOptions,
          ignored: [existingIgnored, "**/data/**"],
        };
      } else {
        config.watchOptions = {
          ...config.watchOptions,
          ignored: ["**/node_modules/**", "**/.git/**", "**/.next/**", "**/data/**"],
        };
      }
    }
    return config;
  },
};

export default nextConfig;
