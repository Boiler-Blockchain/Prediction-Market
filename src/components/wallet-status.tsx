'use client'

import { signInToExchange } from '@/lib/auth/sign-in'
import { useEffect, useState, type ReactNode } from 'react'
import { useAccount, useConnect, useDisconnect, useSignMessage, useSwitchChain } from 'wagmi'
import { projectId, networks } from '@/lib/wallet/config'
import { LinkWallet } from './link-wallet'

type AuthSession = { address: string; expiresAt: number; linked: boolean | null } | null

type Options = { alternative?: ReactNode; onLogout?: () => Promise<void> }

export function WalletStatus({ alternative, onLogout }: Options) {
  const { address, chain, chainId, isConnected } = useAccount()
  const { connectors, connectAsync } = useConnect()
  const { disconnect } = useDisconnect()
  const { switchChainAsync } = useSwitchChain()
  const supported = networks[0].id
  const wallets = connectors.some(c => c.id !== 'injected')
    ? connectors.filter(c => c.id !== 'injected') : connectors
  const { signMessageAsync, isPending } = useSignMessage()
  const [session, setSession] = useState<AuthSession>(null)
  const [loadingSession, setLoadingSession] = useState(true)
  const [sessionFailed, setSessionFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  async function walletAction(run: () => Promise<unknown>) {
    setWorking(true)
    setError(null)
    try {
      await run()
    } catch (err) {
      setError(err instanceof Error && /reject|cancel/i.test(err.message)
        ? 'Wallet request cancelled.'
        : 'Open your wallet extension, enable Sepolia and try again.')
    } finally {
      setWorking(false)
    }
  }

  useEffect(() => {
    let active = true
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!data || !('session' in data)) throw new Error()
        return data as { session: AuthSession }
      })
      .then((result) => { if (active) setSession(result.session) })
      .catch(() => { if (active) setSessionFailed(true) })
      .finally(() => { if (active) setLoadingSession(false) })
    return () => { active = false }
  }, [])

  async function signIn() {
    if (!address || chainId !== supported) return
    setWorking(true)
    setError(null)
    try {
      await signInToExchange(address, chainId, message => signMessageAsync({ account: address, message }))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Wallet sign-in failed. Please try again.'
      setError(message.includes('User rejected') ? 'Signature request cancelled. You are still connected.' : message)
    } finally {
      setWorking(false)
    }
  }

  async function signOut() {
    if (working) return
    setWorking(true)
    setError(null)
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) throw new Error('Could not sign out. Please try again.')
      setSession(null)
      if (!projectId && isConnected) disconnect()
      await onLogout?.().catch(() => setError('Signed out of BoilerMarket. Select Use another account to finish signing out of Privy.'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign out.')
    } finally {
      setWorking(false)
    }
  }

  if (loadingSession) return <p role="status">Checking sign-in…</p>
  if (sessionFailed) return <div className="wallet-panel">
    <p role="alert">We couldn’t check your session. Your account hasn’t changed.</p>
    <button className="auth-button" onClick={() => window.location.reload()}>Retry</button>
  </div>

  const signedInForConnectedWallet = Boolean(session && address && session.address.toLowerCase() === address.toLowerCase())
  return (
    <div className="wallet-panel">
      {!loadingSession && !session && alternative}
      {alternative && !session ? <p className="wallet-detail">Already traded with MetaMask? Use the same wallet below to keep your balance and history.</p> : null}
      {projectId ? <appkit-button /> : session ? null : isConnected ? (
        <button className="auth-button secondary" disabled={working} onClick={() => disconnect()}>Disconnect wallet</button>
      ) : wallets.map(connector => (
        <button key={connector.uid} className="auth-button" disabled={working}
          onClick={() => walletAction(async () => {
            if (!await connector.getProvider()) throw new Error('No injected provider')
            return connectAsync({ connector })
          })}>
          {connector.id === 'injected' ? 'Connect browser wallet' : 'Connect ' + connector.name}
        </button>
      ))}
      {session ? (
        <div className="auth-status" role="status">
          <p className="wallet-detail">Signed in as <code>{session.address}</code>.</p>
          {isConnected && !signedInForConnectedWallet && <p className="wallet-detail">Your browser wallet differs from the signed-in wallet. Opening markets keeps your current session.</p>}
          {/* /trade serves a standalone HTML document through a route handler. */}
          <form action="/trade" method="get"><button className="auth-button" disabled={working}>Open markets</button></form>
          <button className="auth-button secondary" disabled={working} onClick={signOut}>Sign out</button>
        </div>
      ) : isConnected && address ? (
        <>
          <p className="wallet-detail">
            Connected: <code>{address}</code>{chain ? ` on ${chain.name}` : ''}
          </p>
          {chainId !== supported ? <button className="auth-button" disabled={working}
              onClick={() => walletAction(() => switchChainAsync({ chainId: supported }))}>Switch to Sepolia</button> :
            <button className="auth-button" onClick={signIn} disabled={working || isPending}>
              {working || isPending ? 'Signing in…' : 'Sign in with wallet'}
            </button>
          }
        </>
      ) : <p className="wallet-detail">Browser wallets sign in with a message on Sepolia.</p>}
      {session?.linked && <p className="wallet-detail">Two wallets share this portfolio.</p>}
      {session?.linked === false && alternative && <LinkWallet current={session.address} />}
      {session?.linked === null && <p className="wallet-detail">Link status unavailable. Reload to try again.</p>}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </div>
  )
}
