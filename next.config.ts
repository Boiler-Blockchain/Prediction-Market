import type { NextConfig } from 'next'

const id = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID?.trim()
if (id && !/^[0-9a-f]{32}$/i.test(id)) {
  throw new Error('Invalid Reown project ID. Leave NEXT_PUBLIC_REOWN_PROJECT_ID blank for browser wallets.')
}
const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/api{,/admin,/maintenance}': ['./engine/target/debug/market', './runtime-python/**/*', './reputation/*.py'],
    '/trade{,/**}': ['./app/index.html','./app/style.css','./app/ui.js'],
  },
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        {key: 'X-Frame-Options', value: 'DENY'},
        {key: 'X-Content-Type-Options', value: 'nosniff'},
        {key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin'},
      ]
    }, {
      // Keep the trading document's stricter standalone policy intact.
      source: '/',
      headers: [{key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"}]
    }]
  }
}

export default nextConfig
