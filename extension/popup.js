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
  const isEmail = s.did && s.authKind === 'email';
  const isGuest = s.did && s.authKind === 'guest';
  const waiting = !isEmail && Boolean(s.pendingEmail);

  $('guestInfo').hidden = !isGuest;
  $('guestDid').textContent = isGuest ? s.did : '';

  $('emailAuthSection').hidden = Boolean(isEmail);
  $('emailPrompt').hidden = Boolean(isGuest) || waiting;
  $('emailStep').hidden = waiting;
  $('codeStep').hidden = !waiting;
  $('pendingEmail').textContent = s.pendingEmail || '';
  if (waiting) setTimeout(() => $('code').focus(), 50);

  $('signedIn').hidden = !isEmail;
  $('did').textContent = isEmail ? s.did : '';

  $('autoRestore').checked = s.autoRestore;
  $('reviewBeforeMask').checked = s.reviewBeforeMask !== false;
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
$('reviewBeforeMask').addEventListener('change', () => call('setSettings', { reviewBeforeMask: $('reviewBeforeMask').checked }));
$('customTerms').addEventListener('change', () => call('setSettings', { customTerms: $('customTerms').value }));
$('server').addEventListener('change', async () => {
  render(await call('setSettings', { server: $('server').value }));
  status('Server saved');
});

let forgetArmed = null;
$('forget').addEventListener('click', async () => {
  if (!forgetArmed) {
    $('forget').textContent = 'Click again to delete';
    status('This deletes every mapping sealed from this browser. Tokens in old chats will no longer restore.', true);
    forgetArmed = setTimeout(() => {
      forgetArmed = null;
      $('forget').textContent = 'Delete my vault data';
      status('');
    }, 5000);
    return;
  }
  clearTimeout(forgetArmed);
  forgetArmed = null;
  $('forget').textContent = 'Delete my vault data';
  status('Deleting…');
  try {
    const r = await call('forgetAll');
    status(r.remote ? 'Deleted from your T3 vault and this browser.' : 'Deleted from this browser.');
  } catch (e) {
    status(e.message, true);
  }
});

// Store builds only reach the public server, so hide the developer server setting there.
const devBuild = (chrome.runtime.getManifest().host_permissions ?? []).some((p) => /localhost|127\.0\.0\.1/.test(p));
$('serverBox').hidden = !devBuild;

call('state').then(render).catch((e) => status(e.message, true));
