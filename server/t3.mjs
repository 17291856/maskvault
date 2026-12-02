// Shared Terminal 3 (T3N) helpers for MaskVault's Node side.
// The developer key is read from the T3N_API_KEY environment variable and never logged.
import {
  T3nClient,
  TenantClient,
  setEnvironment,
  getNodeUrl,
  loadWasmComponent,
  fetchTrustedManifest,
  eth_get_address,
  metamask_sign,
  createEthAuthInput,
  createEmailOtpAuthInput,
  invoke,
} from '@terminal3/t3n-sdk';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_PATH = path.join(ROOT, 'config', 't3.json');
export const NETWORK = process.env.T3N_NETWORK || 'sandbox';

setEnvironment(NETWORK);

let wasmPromise;
let anchorPromise;
const wasm = () => (wasmPromise ??= loadWasmComponent());
const anchor = () => (anchorPromise ??= fetchTrustedManifest(NETWORK));

/**
 * A secret from the environment. On Windows a user-scope variable set after this
 * process started is not inherited, so fall back to the user's registry copy.
 */
async function envSecret(name) {
  if (process.env[name]) return process.env[name];
  if (process.platform === 'win32') {
    const { execFileSync } = await import('node:child_process');
    try {
      const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const m = out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(\\S+)`));
      if (m) return m[1];
    } catch {
      // not set
    }
  }
  throw new Error(`${name} is not set (set it as an environment variable).`);
}

let agentKeyCache;
export const agentKey = async () => (agentKeyCache ??= await envSecret('MASKVAULT_AGENT_KEY'));

/**
 * Call the vault as the MaskVault agent for `subjectDid` (the user who signed in
 * through T3N email OTP). The contract accepts a named subject only from this
 * agent's DID; credits are billed to the agent, so users need no T3 credits.
 */
export async function invokeAsAgent(cfg, fn, input, subjectDid, client = 'web') {
  return invoke({
    baseUrl: getNodeUrl(),
    apiKey: await agentKey(),
    request: {
      contract_id: cfg.contractName,
      contract_version: cfg.contractVersion,
      function_name: fn,
      input: subjectDid ? { ...input, subject: subjectDid, client } : { ...input, client },
    },
  });
}

/** Developer (tenant owner) session, signed with the developer key. */
export async function connectDeveloper() {
  const key = await envSecret('T3N_API_KEY');
  const address = eth_get_address(key);
  const t3n = new T3nClient({
    trustAnchor: await anchor(),
    wasmComponent: await wasm(),
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  const did = (await t3n.authenticate(createEthAuthInput(address))).value;
  const tenant = new TenantClient({ t3n, baseUrl: getNodeUrl(), tenantDid: did });
  return { t3n, tenant, did };
}

/**
 * End-user session via email OTP. T3N emails the code; `getOtpCode` must resolve
 * with what the user typed. Every user gets their own DID (same email -> same DID).
 */
export async function connectUserByEmail(email, getOtpCode, locale) {
  const t3n = new T3nClient({ trustAnchor: await anchor(), wasmComponent: await wasm() });
  await t3n.handshake();
  const did = (await t3n.authenticate(createEmailOtpAuthInput({ email, getOtpCode, ...(locale ? { locale } : {}) }))).value;
  return { t3n, did };
}

/**
 * Browser guest session via an ephemeral Ethereum key generated in the user's
 * browser. Never logs the key. Same private key -> same DID.
 */
export async function connectUserByEthKey(privateKey) {
  const key = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
  const address = eth_get_address(key);
  const t3n = new T3nClient({
    trustAnchor: await anchor(),
    wasmComponent: await wasm(),
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  const did = (await t3n.authenticate(createEthAuthInput(address))).value;
  return { t3n, did };
}

export async function loadConfig() {
  try {
    return JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  } catch {
    return null;
  }
}

export async function saveConfig(cfg) {
  await mkdir(path.dirname(CONFIG_PATH), { recursive: true });
  await writeFile(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n');
}

/** Call one MaskVault contract function as the given session. */
export async function callVault(t3n, cfg, fn, input = {}, extra = {}) {
  return t3n.executeAndDecode({
    contract_id: cfg.contractName,
    contract_version: cfg.contractVersion,
    function_name: fn,
    input,
    ...extra,
  });
}
