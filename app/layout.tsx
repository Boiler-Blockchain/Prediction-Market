import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { Providers } from '@/components/providers'
import './globals.css'

export const metadata: Metadata = {
  title: 'BoilerMarket',
  description: 'A social forecasting platform',
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Only the public connector state may cross the React client boundary.
  const cookies = (await headers()).get('cookie')?.split(/;\s*/).find(c => c.startsWith('wagmi.store=')) ?? null

  return (
    <html lang="en">
      <body>
        <Providers cookies={cookies}>{children}</Providers>
      </body>
    </html>
  )
}
