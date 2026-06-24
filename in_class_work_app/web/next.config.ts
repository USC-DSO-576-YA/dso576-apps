import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // App is server-rendered; instructor-only fields (MCQ correct_choice) are
  // stripped server-side, so no special client config is required.
  reactStrictMode: true,
};

export default nextConfig;
