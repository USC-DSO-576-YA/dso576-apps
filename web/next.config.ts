import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Server-rendered app; instructor-only fields are stripped server-side, so no
  // special client config is required.
  reactStrictMode: true,
};

export default nextConfig;
