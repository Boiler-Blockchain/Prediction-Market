// Both login paths prove control of the selected address against the same nonce.
export async function signInToExchange(
  address: string,
  chainId: number,
  sign: (message: string) => Promise<string>
) {
  const challengeResponse = await fetch('/api/auth/siwe/nonce', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, chainId }),
  })
  const challenge = (await challengeResponse.json()) as { message?: string; error?: string }
  if (!challengeResponse.ok || !challenge.message) throw new Error(challenge.error ?? 'Could not start sign-in.')
  const signature = await sign(challenge.message)
  const verifyResponse = await fetch('/api/auth/siwe/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: challenge.message, signature }),
  })
  const result = (await verifyResponse.json()) as { address?: string; error?: string }
  if (!verifyResponse.ok || !result.address) throw new Error(result.error ?? 'Could not verify wallet sign-in.')
  if (address.toLowerCase() !== result.address.toLowerCase()) throw new Error('Wallet changed. Please check your account.')
  window.location.replace('/trade')
}
