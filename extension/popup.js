const $ = (id) => document.getElementById(id);
const call = (type, extra = {}) =>
  chrome.runtime.sendMessage({ type, ...extra }).then((r) => {
    if (!r?.ok) throw new Error(r?.error || 'Something went wrong');
    return r.data;
  });
const status = (msg, err = false) => {
  $('status').textContent = msg || '';
  $('status').className = `status${err ? ' err' : ''}`;
};

function render(s) {
  const waiting = !s.did && Boolean(s.pendingEmail);
  $('emailStep').hidden = waiting;
  $('codeStep').hidden = !waiting;
  $('pendingEmail').textContent = s.pendingEmail || '';
  if (waiting) setTimeout(() => $('code').focus(), 50);
  $('signedOut').hidden = Boolean(s.did);
  $('signedIn').hidden = !s.did;
  $('did').textContent = s.did || '';
  $('autoRestore').checked = s.autoRestore;
  $('customTerms').value = s.customTerms;
  $('server').value = s.server;
  if (s.signedOut) status('Your T3 vault session ended. Sign in again to keep sealing your maps.', true);
}

$('send').addEventListener('click', async () => {
  const email = $('email').value.trim();
  if (!email) return;
  status('Sending code…');
  try {
    await call('loginStart', { email });
    render(await call('state'));
    status('');
  } catch (e) {
    status(e.message, true);
  }
});

$('verify').addEventListener('click', async () => {
  const code = $('code').value.trim();
  if (!code) return;
  status('Checking…');
  try {
    await call('loginVerify', { code });
    render(await call('state'));
    status('Signed in');
  } catch (e) {
    render(await call('state'));
    status(`${e.message} Request a new code.`, true);
  }
});

$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('verify').click(); });
$('email').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('send').click(); });
$('changeEmail').addEventListener('click', async () => {
  await call('loginCancel');
  render(await call('state'));
});

$('logout').addEventListener('click', async () => {
  render(await call('logout').then(() => call('state')));
  status('Signed out');
});

$('autoRestore').addEventListener('change', () => call('setSettings', { autoRestore: $('autoRestore').checked }));
$('customTerms').addEventListener('change', () => call('setSettings', { customTerms: $('customTerms').value }));
$('server').addEventListener('change', async () => {
  render(await call('setSettings', { server: $('server').value }));
  status('Server saved');
});

call('state').then(render).catch((e) => status(e.message, true));
