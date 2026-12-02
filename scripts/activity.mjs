// Print recent MaskVault activity from the T3N organisation log (developer is the org admin).
import { connectDeveloper, loadConfig } from '../server/t3.mjs';
const cfg = await loadConfig();
const { t3n } = await connectDeveloper();
const page = await t3n.getActivityLog({ limit: 20, did: cfg.agentDid });
console.log('next_seq', page.next_seq, 'rows', page.entries.length);
for (const e of page.entries.slice(0, 12)) {
  console.log(e.seq_no, new Date(e.timestamp_ms).toISOString(), e.caller_type, e.function, e.outcome, JSON.stringify(e.custom ?? {}), e.contract.slice(0, 30));
}
