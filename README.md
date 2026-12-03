# MaskVault

**Mask personal data before you paste it into any AI. Restore the AI's reply afterwards. The re-identification map stays sealed in a Terminal 3 TEE vault.**

People paste leases, medical notes, CVs and customer emails into ChatGPT, Claude and Gemini every day, and with them names, national ID numbers, phone numbers and home addresses. MaskVault swaps those details for tokens like `[NAME_1]` in your browser, so the AI only ever sees placeholders. When the answer comes back, one click puts the real values back, and that restore runs inside a Terminal 3 (T3N) trusted execution environment.

**Live:** <https://maskvault.onrender.com> (T3N testnet) · **Usage stats:** <https://maskvault.onrender.com/stats>

Built for the [Terminal 3 Build+Scale Agent Micro Grant](https://dorahacks.io/hackathon/t3-build-scale-grant).

## How it works

```text
 Browser                         MaskVault server                 Terminal 3 network (T3N)
 ───────                         ────────────────                 ────────────────────────
 1. Paste text
 2. mask.js finds PII locally
    "王小明" -> [NAME_1]
 3. Copy masked text -> any AI
                                                                  
 4. First real mask   ───────►  guest Eth key auth ────────────► browser gets a guest DID (optional email OTP for cross-device)
 5. Seal the map     ───────►  MaskVault agent relays ────────► z:<tenant>:maskvault (TEE)
                                 for the user's DID                 seal -> private KV map
 6. Paste AI reply   ───────►  MaskVault agent  ───────────────► restore runs in the enclave,
 7. Real values back ◄───────                    ◄─────────────── returns restored text only
```

- **Masking happens in the browser.** The original text is never sent to an AI. `src/mask.js` detects Taiwanese national IDs and resident certificates (checksum-validated), mobile and landline numbers, Taiwanese street addresses, emails, payment cards (Luhn-checked), dates of birth, passport, NHI card and bank account numbers, labelled names (`姓名：`, `Name:`), surname + honorific (`陳美麗小姐`), and your own custom terms.
- **The map lives in a TEE.** The `maskvault` contract (Rust → WASM) stores each user's map in a private T3N KV map that only the contract can read or write. The contract imports no HTTP interface, so a sealed value cannot leave the enclave through it.
- **Restore runs in the enclave.** The contract replaces tokens inside the TEE and returns only the restored text. It tolerates the ways models mangle tokens: `【NAME_1】`, `[NAME 1]`, `[ NAME-1 ]`, bare `NAME_1`.
- **Every active browser has a T3N identity.** The first time you actually mask personal data, MaskVault lazily generates one random Ethereum key in your browser and authenticates a guest DID on T3N (zero credits required, same idea as a browser wallet). Anyone who wants to restore on another device can sign in with T3N email OTP anytime to use a cross-device DID.
- **Users need no credits.** A new T3N user (guest or email) starts with zero credits, so they cannot pay for contract calls or for delegation. The MaskVault agent (an org agent with its own API key and credit balance) relays calls for the user's DID. The contract accepts a named `subject` **only** from the MaskVault agent's DID; any other caller naming a subject is refused (see `resolve_subject` in `contract/src/logic.rs`).
- **Nothing sensitive is logged.** The server never logs request bodies. The public stats page counts DIDs and calls only.

### Contract functions

| Function | What it does |
|---|---|
| `seal` | Merge `[TOKEN] -> value` pairs into one of the user's sessions. Rejects a token that already maps to a different value. |
| `restore` | Replace tokens in an AI reply inside the enclave. Returns the text, the number restored and any tokens never used. |
| `sessions` | List the user's sessions: label, token count per type, timestamps. Never values. |
| `forget` | Delete one session, or all of the user's sessions. |

### Trust model and limits

- The MaskVault server sees the map in transit when you seal it, and sees restored replies. It keeps neither: sessions use stateless HMAC-signed tokens (so server restarts never sign users out), and nothing is written to disk except pseudonymous fallback counts.
- **Guest DID disclosure:** When a user has not signed in with email, MaskVault lazily creates one guest DID per browser (via a browser-local random Ethereum key) **only on the first real mask** — never for idle page loads or empty clicks. Every DID and call counted on `/stats` and in T3N's activity log corresponds to real usage.
- Because the agent relays for users, users trust the MaskVault server to pass their own DID. The contract still guarantees that only the MaskVault agent can act for a named subject. If T3N adds a zero-credit delegation path for end users, `seal`/`restore` already work on delegated calls (the subject is then the grantor, enforced by the host).
- Detection is pattern-based. Review the masked text before you paste it; add anything it missed as a custom term.

## Browser extension (ChatGPT, Claude, Gemini)

The extension removes the copy-paste loop. A **Mask** button sits by the chat box on chatgpt.com, claude.ai and gemini.google.com (or press **Alt+M**): it swaps personal data in your draft for tokens before you send. Tokens in the AI's reply are restored on your screen only (dotted underline), so the AI never sees the real values.

- Ready immediately (guest DID): on your first **Mask**, the extension automatically creates one guest DID for this browser and seals new pairs into your T3 TEE vault, so reopening chats after a browser restart restores tokens from the TEE without keeping PII on disk.
- Email OTP sign-in (optional in popup): switches to an email-backed DID so you can restore across devices.

```bash
node scripts/build-extension.mjs   # copies src/mask.js into extension/, draws icons
# chrome://extensions → Developer mode → Load unpacked → select extension/
```

**Edge users**: install it in one click from [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/piiginapaebdogbmflphibgibelldong). Chrome and Brave users load it manually from the latest [GitHub release](https://github.com/17291856/maskvault/releases/latest).

To publish in Microsoft Edge Add-ons, run `node scripts/package-store.mjs`. It writes `release/maskvault-store.zip` (only `maskvault.onrender.com` in `host_permissions`, no localhost) and a store logo. The listing text, permission notes and reviewer steps are in [docs/edge-store-listing.md](docs/edge-store-listing.md). Privacy policy: <https://maskvault.onrender.com/privacy>.

## Run it locally

Requirements: Node.js 22+, a T3N developer key from <https://www.terminal3.io/claim-page>. Building the contract also needs Rust with the `wasm32-wasip2` target.

```bash
npm install
npm test                                # masking engine tests

# one-time T3N setup (reads T3N_API_KEY from the environment, never prints it)
node scripts/setup.mjs 0.2.0            # register the contract, create the private map, round-trip test
node scripts/agent.mjs 12000            # create the org + MaskVault agent, fund it with credits
                                        # the agent key is stored as MASKVAULT_AGENT_KEY

npm start                               # http://localhost:5188
```

`config/t3.json` holds the public identifiers (tenant, contract, org and agent DIDs). Keys are only ever read from environment variables.

### Contract

```bash
cd contract
cargo test
cargo build --target wasm32-wasip2 --release
cp target/wasm32-wasip2/release/maskvault_contract.wasm dist/
```

On Windows machines where application control blocks Rust build scripts, `contract/build-wsl.sh` runs the same steps in WSL.

## Deploy

`render.yaml` deploys the server to Render (free plan). Set `MASKVAULT_AGENT_KEY` in the Render dashboard. The developer key is not needed at runtime. The free plan sleeps after 15 idle minutes, so the first request can take up to a minute and sign-ins reset when it sleeps.

## Project layout

```text
src/mask.js          masking + restore engine (browser and Node)
public/              web UI (English / 中文), stats page
extension/           Chrome extension (MV3) for ChatGPT, Claude, Gemini
server/server.mjs    static files, email-OTP sign-in, vault API, usage stats
server/t3.mjs        T3N helpers: developer session, user OTP session, agent relay
contract/            Rust TEE contract (seal / restore / sessions / forget)
scripts/             setup, agent creation, balance, relay probe
test/                masking engine tests
```

## License

MIT
