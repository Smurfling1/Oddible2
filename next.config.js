/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    // LAST LIGHT (the zombie game) lives as a static web build in /public/lastlight
    return [
      { source: "/lastlight", destination: "/lastlight/index.html", permanent: false },
      { source: "/lastlight/", destination: "/lastlight/index.html", permanent: false },
    ];
  },
};

module.exports = nextConfig;
