// One-time deploy: register the MaskVault contract, create its private map, then
// run a seal -> restore -> sessions -> forget round trip as the developer.
//   node scripts/setup.mjs [version]
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { connectDeveloper, loadConfig, saveConfig, callVault, ROOT, NETWORK } from '../server/t3.mjs';

const TAIL = 'maskvault';
const MAP_TAIL = 'vault';
const WASM = path.join(ROOT, 'contract', 'dist', 'maskvault_contract.wasm');

const prev = (await loadConfig()) ?? {};
const version = process.argv[2] ?? prev.contractVersion ?? '0.1.0';

const { t3n, tenant, did } = await connectDeveloper();
console.log('Connected as tenant:', did);

let cfg = prev;
if (prev.contractVersion === version && prev.contractName && prev.network === NETWORK) {
  console.log(`Contract ${prev.contractName}@${version} already registered (id ${prev.contractId}); skipping register.`);
} else {
  const res = await tenant.contracts.register({ tail: TAIL, version, wasm: await readFile(WASM) });
  cfg = { ...prev, network: NETWORK, tenantDid: did, contractName: res.name, contractId: res.contract_id, contractVersion: version, mapTail: MAP_TAIL };
  await saveConfig(cfg);
  console.log('Registered:', res.name, 'id', res.contract_id, 'version', version);
}

// During an upgrade the live server still calls the previous version until it is
// redeployed with the new config, so keep that version's access to the map for now.
// Afterwards run `node scripts/map-access.mjs` to limit the map to the current version.
const ids = [...new Set([cfg.contractId, prev.contractId].filter((id) => id !== undefined))];
if (ids.length > 1) console.log(`Upgrade: map access kept for previous contract id ${prev.contractId} until scripts/map-access.mjs is run.`);
const access = { only: ids };
try {
  await tenant.maps.create({ tail: MAP_TAIL, visibility: 'private', writers: access, readers: access });
  console.log('Created map', MAP_TAIL);
} catch (e) {
  if (!/already exists/i.test(String(e?.message ?? e))) throw e;
  await tenant.maps.update(MAP_TAIL, { writers: access, readers: access });
  console.log('Map existed; access updated to contract', cfg.contractId);
}

// Round trip with fictional data.
const session = 'setup-check';
console.log('seal    ->', await callVault(t3n, cfg, 'seal', { session, label: 'setup check', tokens: { '[NAME_1]': '測試人', '[PHONE_1]': '0900-000-000' } }));
console.log('restore ->', await callVault(t3n, cfg, 'restore', { session, text: '請 [NAME_1] 回電 【PHONE_1】。' }));
console.log('sessions->', JSON.stringify(await callVault(t3n, cfg, 'sessions', {})));
console.log('forget  ->', await callVault(t3n, cfg, 'forget', { session }));
console.log('Done. Config saved to config/t3.json');
