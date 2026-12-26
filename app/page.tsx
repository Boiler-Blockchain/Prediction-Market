import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/server'
import PrivyLogin from '@/components/privy-login'

export default async function Home({ searchParams }: {
  searchParams: Promise<{ manage?: string }>
}) {
  const managing = (await searchParams).manage === '1'
  // Let the client retry a failed lookup without treating it as a new account.
  if (!managing && await getSession().catch(() => null)) redirect('/trade')

  return (
    <main className="page-shell">
      <section className="hero">
        <p className="eyebrow">Crypto prediction markets</p>
        <h1>BoilerMarket</h1>
        <p className="intro">Trade on Bitcoin, Ethereum and Solana with play money and build your forecasting record.</p>
        <PrivyLogin />
        <p className="scope-note">
          Everyone starts with $1,000 in play money. No deposit required.
        </p>
      </section>
    </main>
  )
}
