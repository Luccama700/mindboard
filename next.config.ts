import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // /v2/* shows a signed in account's own day: nothing between the server and
  // that browser may keep a copy, and it is never indexed.
  //
  // /share/* is the only page reachable without a session (a link's token is
  // its only access): never indexed, never cached, never sent as a referrer.
  async headers() {
    return [
      {
        source: "/v2/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/share/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/groups", destination: "/tasks", permanent: true },
      {
        source: "/groups/:id",
        destination: "/tasks?group=:id",
        permanent: true,
      },
      { source: "/inbox", destination: "/tasks?group=inbox", permanent: true },
    ];
  },
};

export default nextConfig;
