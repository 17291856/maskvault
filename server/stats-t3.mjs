// Usage stats read from Terminal 3's organisation activity log, so they survive
// restarts and can be checked against T3N itself. Every vault call the MaskVault
// agent makes is logged by the node with the contract's labels: `user` (the
// pseudonymous DID it acted for) and `client` (web or extension).
// Needs the developer key (the org admin), read from T3N_API_KEY.
import { connectDeveloper } from './t3.mjs';

const CACHE_MS = 10 * 60_000;
const PROBE_DID = 'did:t3n:0123456789abcdef0123456789abcdef01234567';
const MAX_PAGES = 30;

let dev = null;
let cache = null;
let cacheAt = 0;
let inflight = null;

async function devClient(fresh = false) {
  if (!dev || fresh) dev = (await connectDeveloper()).t3n;
  return dev;
}

async function collect(cfg) {
  const entries = [];
  let before;
  for (let page = 0; page < MAX_PAGES; page++) {
    const opts = { did: cfg.agentDid, contract: cfg.contractName, limit: 1000, ...(before !== undefined && { before_seq: before }) };
    let report;
    try {
      report = await (await devClient()).getActivityLog(opts);
    } catch {
      report = await (await devClient(true)).getActivityLog(opts); // session expired: reconnect once
    }
    entries.push(...report.entries);
    if (report.next_seq == null) break;
    before = report.next_seq;
  }
  return entries;
}

function summarise(entries, cfg) {
  const users = new Map(); // did -> { first, calls }
  const calls = {};
  const clients = {};
  let total = 0;
  for (const e of entries) {
    const user = e.custom?.user;
    // Test traffic (scripts/probe-agent.mjs) is labelled client=test and never counted.
    if (e.outcome !== 'success' || !user || e.custom?.client === 'test' || user === PROBE_DID) continue;
    total++;
    calls[e.function] = (calls[e.function] ?? 0) + 1;
    const client = e.custom?.client ?? 'unknown';
    clients[client] = (clients[client] ?? 0) + 1;
    const day = new Date(e.timestamp_ms).toISOString().slice(0, 10);
    const u = users.get(user) ?? { first: day, calls: 0 };
    if (day < u.first) u.first = day;
    u.calls++;
    users.set(user, u);
  }
  const newUsersByDay = {};
  for (const u of users.values()) newUsersByDay[u.first] = (newUsersByDay[u.first] ?? 0) + 1;
  const latest = entries[0];
  return {
    source: 'terminal3-activity-log',
    network: cfg.network,
    contract: cfg.contractName,
    agent: cfg.agentDid,
    uniqueDids: users.size,
    activeUsers: users.size,
    totalCalls: total,
    calls,
    clients,
    newUsersByDay,
    since: Object.keys(newUsersByDay).sort()[0] ?? null,
    latestEntry: latest ? { seq_no: latest.seq_no, hash: latest.hash, at: new Date(latest.timestamp_ms).toISOString() } : null,
    updatedAt: new Date().toISOString(),
  };
}

/** Cached for 10 minutes; concurrent callers share one fetch. */
export async function t3Stats(cfg) {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  inflight ??= collect(cfg)
    .then((entries) => {
      cache = summarise(entries, cfg);
      cacheAt = Date.now();
      return cache;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
