import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // firebase-admin must stay a Node.js dependency (never bundled for the client).
  serverExternalPackages: ["firebase-admin"],
  async headers() {
    return [{ source: "/sw.js", headers: [
      { key: "Content-Type", value: "application/javascript; charset=utf-8" },
      { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
      { key: "Service-Worker-Allowed", value: "/" },
    ] }, { source: "/firebase-messaging-sw.js", headers: [
      { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
    ] }];
  },
  // The Employees page is now called Team.
  async redirects() {
    return [{ source: "/admin/employees", destination: "/admin/team", permanent: true }];
  },
};

export default bundleAnalyzer({ enabled: process.env.ANALYZE === "true", openAnalyzer: false })(nextConfig);
