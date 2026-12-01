// Print the developer's credit balance, and optionally the cost of one vault call.
//   node scripts/balance.mjs [--probe]
import { formatTokens } from '@terminal3/t3n-sdk';
import { connectDeveloper, loadConfig, callVault } from '../server/t3.mjs';

const { t3n, did } = await connectDeveloper();
const show = (row) => JSON.stringify(row, (k, v) => (typeof v === 'number' && /balance|available|locked|amount/i.test(k) ? `${v} (${formatTokens(v)})` : v));
const before = await t3n.getBalance();
console.log('Developer', did);
console.log('Balance:', show(before));
if (process.argv.includes('--probe')) {
  const cfg = await loadConfig();
  await callVault(t3n, cfg, 'sessions', {});
  const after = await t3n.getBalance();
  console.log('After one `sessions` call:', show(after));
}
