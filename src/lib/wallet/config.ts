import { cookieStorage, createStorage, createConfig, http, type Config } from 'wagmi'
import { injected } from 'wagmi/connectors'
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi'
import { sepolia } from '@reown/appkit/networks'

export const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID

// Sepolia is a provisional test network for connection work only. Confirm the
// product's target chain before expanding this list or deploying the app.
export const networks = [sepolia] as const

export const wagmiAdapter = projectId
  ? new WagmiAdapter({
      projectId,
      networks: [...networks],
      ssr: true,
      storage: createStorage({ storage: cookieStorage }),
    })
  : null

export const walletConfig: Config = wagmiAdapter
  ? wagmiAdapter.wagmiConfig as Config
  : createConfig({
      chains: networks,
      connectors: [injected()],
      transports: { [sepolia.id]: http() },
      storage: createStorage({ storage: cookieStorage }),
      ssr: true,
    })
