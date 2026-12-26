# BoilerMarket local exchange

Double-click **Start BoilerMarket.cmd** in the repository root. It opens the exchange in your browser and runs Node in the background. The launcher checks ports 4174 through 4183. Closing the launcher or browser leaves the server running. Startup messages go to app/server.log. To stop the background instance, use Task Manager's Details tab with the Command line column enabled and end only the Node process for BoilerMarket's app/server.mjs. Manual foreground runs use Ctrl+C. Requires Node 22.21+ and Rust with Cargo. No npm install or cloud credentials required.

For a manual start from the repository root:

```sh
cargo build --manifest-path engine/Cargo.toml --bin market
node app/server.mjs
```

## Try the full lifecycle

Each browser profile has its own $1,000 play account. Keep its cookie to retain access. Select Bitcoin, Ethereum or Solana to browse contracts. New markets start without orders or trades. Portfolio shows fills and resting orders. A sell requires available shares. YES and NO holdings stay separate.

Create a BTC, ETH or SOL market with a whole-dollar strike and a UTC cutoff. Bid 60 cents for 10 YES shares. In a second profile, buy 10 NO at 40 cents. A YES result credits $10 to the first account, for a $4 net gain.

Trading ends at the cutoff and open orders stop reserving balances. The local server checks Coinbase Exchange every five seconds starting 15 seconds after the deadline, with a 30-second retry delay per missing candle. The USD one-minute candle starting exactly one minute before cutoff must close strictly above the strike for YES. Equality pays NO. If data is missing the market stays pending. The journal records the price and source URL. The server subscribes to Coinbase Exchange ticker updates for BTC-USD, ETH-USD and SOL-USD. A REST ticker request fills in on startup or after five seconds without a recent trade. The browser checks the server every three seconds. Quotes over 15 seconds old are hidden and cannot seed markets. The USD readout is informational only. Settlement always uses the completed candle described above.

Hourly markets expire on the hour, daily markets at midnight UTC and weekly markets on Monday at midnight UTC. The scheduler skips the final minute of each period. A strike is the first fresh quote observed by the scheduler rounded to the nearest whole dollar, increased by one dollar until unique for the same asset and expiry. The reference quote is recorded in the journal. Recurring markets open with empty books. Earlier demo markets are excluded from discovery. Existing positions remain available through Portfolio.

## Integration

The local Node server owns account checks and settlement. GET /api returns the book, trades and private portfolio. POST /api accepts create, order or cancel with the latest version and a fresh request UUID. A stale version fails before execution. One process serves all profiles. The server replays the SQLite command journal through the Rust binary on startup and each write, then commits before publishing. This trades throughput for simplicity. Use one server per database. The new demo starts with separate accounts. Keep both app/crypto.sqlite and the previous app/local.sqlite private, as it includes session tokens.

The local server uses the team's Python scoring model when Python is available. Scores appear in Portfolio after closing a position. The shared wallet exchange is a separate service with a separate journal. See docs/SHARED.md.
