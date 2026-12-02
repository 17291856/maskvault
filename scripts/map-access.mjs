// Limit the private vault map to the contract version in config/t3.json.
// Run after an upgrade, once the server is redeployed with the new config.
//   node scripts/map-access.mjs
import { connectDeveloper, loadConfig } from '../server/t3.mjs';

const cfg = await loadConfig();
if (!cfg?.contractId || !cfg.mapTail) throw new Error('config/t3.json has no contractId/mapTail; run scripts/setup.mjs first.');
const { tenant } = await connectDeveloper();
const access = { only: [cfg.contractId] };
await tenant.maps.update(cfg.mapTail, { writers: access, readers: access });
console.log(`Map ${cfg.mapTail}: readers and writers limited to contract id ${cfg.contractId} (${cfg.contractName}@${cfg.contractVersion}).`);
