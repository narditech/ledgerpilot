import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "@modelcontextprotocol/sdk"],
};

export default nextConfig;
