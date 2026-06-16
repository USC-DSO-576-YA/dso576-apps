import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // App is server-rendered; nothing exotic needed. Instructor-only fields are
  // stripped server-side, so no special client config is required.
  reactStrictMode: true,
};

export default nextConfig;
