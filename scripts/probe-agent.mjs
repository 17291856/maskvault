// Probe the relayer path: the agent acts for a subject; the developer may not.
import { loadConfig, invokeAsAgent, connectDeveloper, callVault } from '../server/t3.mjs';
const cfg = await loadConfig();
const subject = 'did:t3n:' + '0123456789abcdef0123456789abcdef01234567';
const show = async (label, p) => {
  try { console.log(label, '->', JSON.stringify(await p)); }
  catch (e) { console.log(label, '-> refused:', e?.name ?? '', e?.status ?? '', e?.reason ?? '', String(e?.message ?? e).slice(0, 160)); }
};
await show('agent seal for subject', invokeAsAgent(cfg, 'seal', { session: 'probe', tokens: { '[NAME_1]': 'Probe' } }, subject, 'test'));
await show('agent restore for subject', invokeAsAgent(cfg, 'restore', { session: 'probe', text: 'Hi [NAME_1]' }, subject, 'test'));
const { t3n } = await connectDeveloper();
await show('developer naming subject', callVault(t3n, cfg, 'sessions', { subject }));
await show('agent forget for subject', invokeAsAgent(cfg, 'forget', {}, subject, 'test'));
