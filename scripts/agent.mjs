// Create (once) the MaskVault organisation + agent, and fund the agent.
//   node scripts/agent.mjs [fundCredits]
// The agent API key is shown once by T3N; it is stored as the Windows user
// environment variable MASKVAULT_AGENT_KEY and never printed or written to a file.
import { execFileSync } from 'node:child_process';
import { toBaseUnits, formatTokens } from '@terminal3/t3n-sdk';
import { connectDeveloper, loadConfig, saveConfig } from '../server/t3.mjs';

const fund = Number(process.argv[2] ?? 0);
const cfg = await loadConfig();
const { t3n, did } = await connectDeveloper();
console.log('Developer', did);

if (!cfg.orgDid) {
  const orgs = await t3n.myOrgs();
  cfg.orgDid = orgs[0]?.value ?? (await t3n.createOrganisation('MaskVault')).value;
  await saveConfig(cfg);
  console.log(orgs.length ? 'Using existing org' : 'Created org', cfg.orgDid);
}

if (!cfg.agentDid) {
  const a = await t3n.createAgent(cfg.orgDid, 'MaskVault Agent');
  cfg.agentDid = a.agentDid.value ?? String(a.agentDid);
  cfg.agentKeyId = a.keyId;
  await saveConfig(cfg);
  if (process.platform === 'win32') {
    execFileSync('reg', ['add', 'HKCU\\Environment', '/v', 'MASKVAULT_AGENT_KEY', '/t', 'REG_SZ', '/d', a.apiKey, '/f'], { stdio: 'ignore' });
    console.log('Created agent', cfg.agentDid, '- API key saved to user env MASKVAULT_AGENT_KEY');
  } else {
    console.log('Created agent', cfg.agentDid, '- set MASKVAULT_AGENT_KEY yourself; key not shown again.');
  }
}

if (fund > 0) {
  await t3n.fundAgent(cfg.agentDid, toBaseUnits(fund));
  console.log(`Funded agent with ${fund} credits`);
}
const bal = await t3n.getBalance();
console.log('Developer balance now:', formatTokens(bal.available));
