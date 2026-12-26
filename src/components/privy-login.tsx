'use client'

import { PrivyProvider, usePrivy, useSignMessage, useWallets } from '@privy-io/react-auth'
import { sepolia } from 'viem/chains'
import { useState } from 'react'
import { signInToExchange } from '@/lib/auth/sign-in'
import { WalletStatus } from './wallet-status'

function Options() {
  const { ready, authenticated, login, logout } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const { signMessage } = useSignMessage()
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const wallet = wallets.find(w => w.walletClientType === 'privy')

  async function enter() {
    if (!wallet || working) return
    setWorking(true)
    setError('')
    try {
      const address = wallet.address
      await signInToExchange(address, sepolia.id, async message => {
        const result = await signMessage({ message }, { address, uiOptions: { title: 'Sign in to BoilerMarket' } })
        return result.signature
      })
    } catch {
      setError('Sign-in was not completed. Please try again.')
    } finally {
      setWorking(false)
    }
  }

  const alternative = (
    <div className="social-login">
      {!authenticated ? (
        <>
          <button className="auth-button" disabled={!ready} onClick={() => login({ loginMethods: ['google'] })}>Continue with Google</button>
          <button className="auth-button secondary" disabled={!ready} onClick={() => login({ loginMethods: ['email'] })}>Continue with email</button>
          <small>No extension needed. Privy creates an embedded wallet for your account.</small>
        </>
      ) : (
        <>
          {walletsReady && wallet ? (
            <button className="auth-button" disabled={working} onClick={enter}>{working ? 'Signing in…' : 'Continue to markets'}</button>
          ) : <p className="wallet-detail">Waiting for your embedded wallet…</p>}
          <button className="auth-button secondary" disabled={working} onClick={() => void logout()}>Use another account</button>
        </>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </div>
  )
  return <WalletStatus alternative={alternative} onLogout={async () => { if (authenticated) await logout() }} />
}

export default function PrivyLogin() {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim()
  if (!appId) return <WalletStatus />
  return (
    <PrivyProvider appId={appId} config={{
      loginMethods: ['google', 'email'],
      defaultChain: sepolia,
      supportedChains: [sepolia],
      embeddedWallets: { ethereum: { createOnLogin: 'users-without-wallets' } },
      appearance: { theme: 'dark', accentColor: '#24D29F' }
    }}>
      <Options />
    </PrivyProvider>
  )
}
