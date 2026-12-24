/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['mysql2'],
  devIndicators: false,
  images: { unoptimized: true },
}

export default nextConfig
