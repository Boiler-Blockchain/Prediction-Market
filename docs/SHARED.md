# Shared play market

The desktop launcher uses SQLite and profile cookies. To trade across devices, run one Next.js host with the team's Supabase database. Local demo balances, sample markets and cookies stay separate.

## Release checks

Keep the beta local until a persistent host and HTTPS origin are approved. Run these checks from the repository root with Node 22.21+, pnpm 10, Rust and Python installed.

1. Run `corepack pnpm@10.34.0 install --frozen-lockfile`, `node app/wallet-compat.mjs` and `npm exec --yes --ignore-scripts --package=pnpm@11.0.0 -- pnpm audit --prod`. Investigate each advisory before release. A registry error leaves this check incomplete.
2. Run `pnpm test`, `pnpm test:load`, `pnpm lint` and `cargo test --locked --manifest-path engine/Cargo.toml --all-targets`. From the reputation directory run `python -m unittest discover -s tests`.
3. Set NEXT_PUBLIC_APP_URL before `pnpm build`. Run `pnpm test:production` after the build finishes. This starts a temporary loopback server with database credentials disabled. It checks anonymous routes, access restrictions and frontend assets. It does not test signed-in trading or settlement.
4. Verify the latest local backup with `node app/backup-cli.mjs verify`. Keep archives, keys and environment files out of the release. Leave administrator access empty until trader IDs are confirmed.
5. Before inviting users, test fresh logins through both linked methods, confirm the same portfolio, and verify the monitor reports current prices, settlement and backups. Run only one shared host. Keep the previous build and a verified backup for rollback.

## Configuration

1. Use Node 22.21+, Cargo, Python 3.10+ and pnpm. The score adapter uses only the Python standard library. Set BM_PYTHON if the interpreter is outside PATH.
2. Fill the ignored .env.local from .env.example. Set NEXT_PUBLIC_APP_URL (exact origin), SUPABASE_URL, SUPABASE_SECRET_KEY and SEPOLIA_RPC_URL. Leave NEXT_PUBLIC_REOWN_PROJECT_ID empty to use a browser wallet such as MetaMask. For AppKit, supply the public Reown project ID and configure the same origin there.
3. Inspect existing migrations first. Apply missing files from reputation/migrations in order. 001 creates users, markets, trades and reputation_snapshots. 002 creates wallet challenges and sessions. 003 adds the command journal, execution IDs and the commit function. 004 grants server access and indexes foreign keys. Do not rerun the initial migrations on an existing project.
4. Run `pnpm install --frozen-lockfile`, then `cargo build --manifest-path engine/Cargo.toml --bin market` and `pnpm dev` from the repository root. For a shared environment use `pnpm build` and `pnpm start` behind HTTPS with the corresponding public origin set before building. Use a persistent host with the repository, Python scorer, compiled Rust binary and Node processes available. Use a private development environment until rate limits and moderation are in place.

On Windows, Start Shared BoilerMarket.cmd builds the engine, syncs packages from the frozen lockfile and starts Next on localhost:3000. Each computer using this development setup must have a trusted server environment. Never give a server key to traders. For other devices, host the app behind HTTPS and share its URL.

## Trader profiles

### Additional sign-in

Apply 008_wallet_links.sql after 007. Start in the portfolio to keep. In Manage account, connect the browser wallet and sign into Privy on the same browser. Check both addresses before signing the two messages. A link is permanent in the beta. The second wallet must have no commands, trades or reputation snapshots. Its profile, preferences and starting balance do not transfer. Other sessions for both portfolios are revoked. Both wallets subsequently use the retained portfolio. Never test a link with accounts you want to keep independent.

The shared launcher checks port 3000 before building. Its readiness endpoint only identifies the web app. Check the monitor separately for settlement delays.

### Recovery and health checks

Start Shared BoilerMarket.cmd runs the local Next.js development server under a supervisor. Restart an older terminal once to pick this up. Keep the window open. A server exit triggers up to five retries after 2, 4, 8, 16 and 32 seconds. Two minutes of uptime resets this budget. Ctrl+C stops supervision. An occupied port stops the restart attempt without terminating another process. This does not restart Windows, wake a sleeping PC or kill an unresponsive server.

The launcher checks the web endpoint and scheduler heartbeat about every 30 seconds. Look for ALERT and CLEARED lines in the terminal or in out/host-health/events.log. The log rolls over at 1 MiB and retains the preceding file. The heartbeat records only time, stale asset symbols, overdue market IDs or a failure category. Prices older than 15 seconds, scheduler silence over 45 seconds, storage errors and unresolved markets more than 90 seconds past cutoff trigger local warnings. No alerts are sent externally. Open Monitor Shared BoilerMarket.cmd for independent replay and backup checks. If a commit is unconfirmed, check the portfolio before resubmitting. The server never automatically resends an order after a lost response.

Run `npm run test:load` with the Rust engine built. This checks 100 conflicting orders, restarts the matching worker and reads 100 separate portfolios with a simulated 15 ms storage delay. It uses no live accounts or remote services. Contiguous read requests share a journal refresh in groups of up to 128 over five milliseconds. Every write separates batches. Uncommitted submissions expire after eight seconds in the exchange queue, including processing time before commit. A commit already sent to storage may still succeed.

Apply 005_trader_profiles.sql after 004. Profiles are optional and scoped to the signed-in wallet's user ID. Use Set profile in the header or Edit profile under Portfolio or Reputation. Choose one of eight built-in avatars, a unique case-insensitive username and an optional 120-character bio. A name change frees the old handle. The shared leaderboard exposes these display fields alongside ranked statistics. The local demo keeps numbered identities.

Profile updates use POST /api/profile and do not affect the exchange journal, balances or scores. The shared exchange still works if profile storage is unavailable.

## Trading flow

Sign in on Sepolia and choose Open markets. The first wallet can create a BTC, ETH or SOL price market and post a YES bid for 10 shares at 60 cents. A different wallet can buy 10 NO at 40 cents. If the market settles YES, the expected balances are $1,004 and $996. Check both portfolios for scores and both trade roles in Supabase. Coinbase Exchange's one-minute USD candle ending at cutoff must close strictly above the strike for YES. Missing data delays payout. The command journal contains the cutoff and settlement evidence. The shared market starts empty. The Next.js Node host starts the scheduler through instrumentation.ts. Keep the host running even with no browsers open. Every five seconds it checks for due payouts, then missing contracts. After each successful command it checks again in one second. It retries storage errors with backoff up to 30 seconds. The reserved system:boilermarket:scheduler user is a non-wallet journal identity. It never submits trades. Reads do not change the journal. If multiple hosts compete, the database sequence check rejects stale commits. After downtime the scheduler catches up on unpaid contracts and skips expired creation periods.

A session maps users.id to engine ID users.id + 2. The server derives identity from the wallet cookie. The client trader field guards against wallet changes. Each Next.js worker reads missing commands before serving requests. The Rust process stays alive across orders. A failed write discards tentative state and triggers replay on the next request. Postgres serializes commits and rejects stale versions and duplicate IDs. The browser refreshes every three seconds.

Scores use the team's provisional Python formula on sales and resolved lots. Only shared journal events feed shared scoring. The earlier standalone run_reputation.py reads the entire trades table including simulations, so it is unnecessary for this flow. The score calculation still scans full fill history. Public hosting and load testing remain separate work.

## Verification

### Multi-admin dashboard

Migration 010 adds the dashboard with an empty administrator list. Only the trusted database owner should maintain `public.bm_admins`. Add one row per verified primary trader ID. Use the trader number shown in the exchange, never a username, engine ID, or secondary wallet ID. Confirm every existing login linked to that portfolio is trusted before granting access. All those logins and existing sessions inherit the role. New links involving an admin are blocked. Delete the membership row to revoke access. Refresh the trading page after a membership change.

The Admin tab opens `/admin`. The dashboard refreshes every 30 seconds while visible. Signed-in traders counts distinct portfolios with unexpired, unrevoked sessions, including idle sessions. Shares and matched trades are lifetime totals counted once per match. Reports and trading concentration flags are private. Dashboard decisions require a reason and a current revision. A conflicting change requires a refresh. Review the latest 30 decisions on the dashboard or use the database log for older decisions. The local moderation command maintains its separate moderation history.

Pausing stops new orders. The host environment pause remains independent. Suspension prevents new orders, market creation, comments, profile edits and new wallet links. Existing orders can still fill unless cancelled. Payouts and cancellations continue. Neither operation changes balances directly.

To rerun the database test, substitute the contents of migration 010 at the marker in reputation/tests/administration.sql after replacing the schema prefix `public.` with `bm_test.` in the migration text. Run the completed script as one transaction in an isolated test database. It rolls back its fixtures.

When multiple strikes share an asset and UTC cutoff, the first verified Coinbase close recorded for that candle determines every strike, including after a restart. A close equal to the strike pays NO. Missing, duplicate or malformed candles leave the market pending. The host retries after 30 seconds.

After building the engine, run `node --test app/shared.test.mjs app/scores.test.mjs`. These checks use the real Rust engine and Python scorer with an in-memory command store, simulated clock and Coinbase responses. They do not need wallet keys or network access.

For a live check, start the shared host and connect two browser profiles using separate Sepolia wallets. Check that the nine recurring books appear without user activity. Follow the trading flow above on a private test project. Close both browsers before expiry, keeping the host running. Sign back in and verify payouts, scores and an empty open order list. Sign out and verify that /trade redirects to the sign-in page.

## Private beta operations

The development launcher and pnpm dev bind to localhost. Each new wallet starts at $1,000 in play cash once. No automatic refills or real-money transfers. Market creation and settlement require the host to stay running.

Apply 006_preferences.sql after 005 for notification read state, score history and synced watchlists. A trader can watch up to 200 markets. Previous browser-only watchlists stay in local storage. The shared app uses the database list. The inbox shows up to 100 private fill, settlement and score updates. Use Mark all as read to sync the read time. The public feed shows matched trades without names.

Run Monitor Shared BoilerMarket.cmd on the trusted host to start a separate read-only console. It replays the journal every minute, lists active markets, flags unresolved contracts after 90 seconds and checks the scoring process when trades exist. It verifies the newest local archive and warns after 75 minutes, on decryption failure or on a journal regression. Old plaintext checkpoints in out/private-journal are no longer generated. Keep any existing files private.

### Local beta backups and recovery

After migration 011, restart the shared Next.js server. The host checks for an encrypted snapshot on startup and every five minutes. A successful archive covers its UTC hour. Failed captures retry on the next check. The PC must be awake with the server running and Supabase reachable. The monitor is optional. The standalone SQLite demo is separate.

Keep the ignored `.env.backup-key` and `out/private-backups` directory private. Losing the key makes existing files unreadable. Both are on this computer, so device loss can destroy all local copies. Do not clear the out directory or commit either path. New files use AES-256-GCM and are authenticated, read back and replayed before rotation. The latest 24 successful hourly files plus one per older date for up to 14 dates are kept. This is a full in-memory snapshot for the single-host beta. Revisit database-native backups before scaling.

Run these from the repository root.

- `npm run backup` creates or verifies this hour’s archive.
- `npm run recovery -- list` lists local archives newest first.
- `npm run recovery -- verify` verifies the latest archive offline with the compiled Rust engine. Append an archive filename to select another.
- `npm run recovery -- export FILENAME.bmb` writes a sensitive plaintext SQL file beside the archive. It never connects to a database. Remove the plaintext file after recovery.

Restore only to a new, isolated Supabase project with the app stopped. Apply migrations 001 through 011 in order. Run the exported SQL as the database owner in one transaction. It rejects nonempty targets, validates restored rows and resets identity counters. It keeps new orders paused, omits login sessions and challenges, and leaves administrator membership empty. The archive retains the old admin list for review. Confirm owner-approved IDs before reauthorizing. Compare the verified journal length, trader balances, links, moderation and scores before switching hosts. Keep the old project untouched. Use an isolated checkout with a separate backup directory for drills. Starting the scheduler can resolve elapsed contracts. After validation, an authorized admin can resume new orders. Authentication provider settings, API credentials, database schema migrations and local SQLite files must be managed separately.

Set BM_PAUSE_CREATION=1 or BM_PAUSE_ORDERS=1 in .env.local and restart the shared host to suspend new custom markets or new orders. Existing orders remain in the book. Cancellation and settlement continue. Set back to 0 to resume. These host controls do not expose a web administrator account.

Each Node process limits requests in one-minute windows. Each signed-in user can read the exchange 120 times, submit 60 trading commands including three market creations, update preferences 60 times and edit a profile 10 times. Sign-in nonce and verification each allow 100 attempts per minute per process. Restarting clears the counters. Use a shared limiter and independent operational monitoring before exposing multiple hosts.

## Standings and tests

Shared rankings require 15 distinct resolved markets and two distinct counterparties in the selected group. Two accounts alone can still earn private scores. This does not establish independent ownership of wallets. Competitions group markets by actual settlement in UTC. Weeks begin Monday, months follow the calendar and terms are January through May, June through July, August through December. Scores use the last settlement in the period as a common reference time. Ties favor more resolved markets and then the lower trader number. Champions are recomputed from the journal under the current formula. The founding badge goes to the first 100 traders with eligible fills. A win for streaks means positive total profit for a resolved contract including both sides and early exits.

With the Rust binary built, run `node --test app/*.test.mjs` and `pnpm exec tsc --noEmit` from the root. Run `python -m unittest discover -s tests` from reputation and `cargo test --all-targets` from engine. Tests use isolated ledgers and simulated prices. The UI smoke test uses a minimal DOM stand-in. Confirm real browser layout and live settlement independently.

## Trading tools

### Private moderation

Apply migration 009 after 008. The server limits comments to six per rolling minute per trader. Repeating a comment across markets within five minutes is blocked. A trader can report another trader's comment once, with a maximum of ten new reports per hour and five attempts per minute on one host. A report never hides content automatically.

From the trusted host in the repository root, run `npm run moderate` to review up to 200 pending reports grouped by comment. Replace 123 with the comment ID in the queue.

- `npm run moderate -- hide 123` hides the comment and closes outstanding reports.
- `npm run moderate -- dismiss 123` closes outstanding reports without changing visibility.
- `npm run moderate -- restore 123` makes the comment visible again.
- `npm run moderate -- history` shows the last 50 decisions.

The private monitor flags pairs sharing at least five resolved markets when at least 90% of each trader's resolved share volume was matched with the other. This is a review prompt only. It does not change payouts, rankings or account access.

Apply 007_market_interactions.sql after 006. The shared market displays the latest 40 plain-text comments per contract. Signed-in traders can post up to six comments per minute on this host. Watch a contract to enable a single YES trade alert. The first later trade at or beyond the threshold appears in the bell, including after reconnecting. This uses matched contract prices, not Coinbase spot quotes. Unwatching leaves an existing alert accessible. Replacing or removing a rule also removes its previous notice.

Probability and candle views use actual YES executions and leave intervals without trades empty. Candle hover shows the interval start and OHLC with share volume. The order ticket estimates current executable depth at the limit. Existing orders support cancellation only. The Resolutions tab lists finalized contracts and links to the Coinbase candle where available.
