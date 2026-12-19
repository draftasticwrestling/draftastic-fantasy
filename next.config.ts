import type { NextConfig } from "next";

function supabaseStorageHostname(): string {
  const u = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (u) {
    try {
      return new URL(u).hostname;
    } catch {
      /* fall through */
    }
  }
  return "qvbqxietcmweltxoonvh.supabase.co";
}

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Default is 1 MB, which rejects wrestler image uploads (boxscore admin)
      // before the action runs. Headshot + full-body PNGs can total ~15 MB.
      bodySizeLimit: "20mb",
    },
  },
  images: {
    // Query strings must be listed exactly. The default pattern allows no search,
    // so a cache-buster like `?v=2` on a belt image crashes next/image.
    localPatterns: [
      { pathname: "**", search: "" },
      { pathname: "/images/**", search: "?v=2" },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: supabaseStorageHostname(),
        // Public bucket paths and signed URLs (`/sign/...`) both live under `object/`.
        // Wrestler headshots may use either; restricting to `public/**` alone breaks next/image.
        pathname: "/storage/v1/object/**",
      },
    ],
  },
  async redirects() {
    return [
      { source: "/leagues/the-founders-league", destination: "/leagues/beat-the-founders-league", permanent: true },
      {
        source: "/leagues/the-founders-league/:path*",
        destination: "/leagues/beat-the-founders-league/:path*",
        permanent: true,
      },
      {
        source: "/internal-admin/leagues/the-founders-league",
        destination: "/internal-admin/leagues/beat-the-founders-league",
        permanent: true,
      },
      {
        source: "/internal-admin/leagues/the-founders-league/:path*",
        destination: "/internal-admin/leagues/beat-the-founders-league/:path*",
        permanent: true,
      },
      { source: "/score", destination: "/event-results", permanent: true },
      { source: "/statistics/free-agents", destination: "/statistics", permanent: true },
      { source: "/results/:eventId", destination: "/event-results/:eventId", permanent: true },
      { source: "/admin/articles", destination: "/internal-admin/articles", permanent: false },
      { source: "/admin/articles/:path*", destination: "/internal-admin/articles/:path*", permanent: false },
      { source: "/admin/draft-testing", destination: "/internal-admin/draft-testing", permanent: false },
      { source: "/admin/draft-testing/:path*", destination: "/internal-admin/draft-testing/:path*", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/_next/static/chunks/:path(.+\\.css)",
        headers: [{ key: "Content-Type", value: "text/css" }],
      },
    ];
  },
};

export default nextConfig;
