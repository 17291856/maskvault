const s = await (await fetch('/api/stats')).json();
const $ = (id) => document.getElementById(id);
const fromT3 = s.source === 'terminal3-activity-log';
$('net').textContent = `T3N ${s.network}`;
$('sourceNote').textContent = fromT3
  ? 'Counted from the Terminal 3 organisation activity log: every vault call the MaskVault agent runs is recorded by the T3N node with a hash, labelled with the pseudonymous DID it acted for. No emails, no masked content, no mappings. Refreshed every 10 minutes.'
  : 'Counted in server memory since the last restart (the Terminal 3 activity log was unavailable). DIDs and call totals only.';
$('dids').textContent = s.uniqueDids;
$('calls').textContent = s.totalCalls;
$('ext').textContent = s.clients?.extension ?? 0;
$('contract').textContent = s.contract ?? '–';
$('agent').textContent = s.agent ?? '–';
$('latest').textContent = s.latestEntry ? `#${s.latestEntry.seq_no} · ${s.latestEntry.hash.slice(0, 16)}… · ${s.latestEntry.at}` : '–';
$('updated').textContent = s.updatedAt ?? 'live';
const rows = (el, entries) =>
  el.replaceChildren(...(entries.length ? entries : [['–', '']]).map(([k, v]) => {
    const tr = document.createElement('tr');
    for (const x of [k, v]) {
      const td = document.createElement('td');
      td.textContent = x;
      tr.append(td);
    }
    return tr;
  }));
rows($('byFn'), Object.entries(s.calls ?? {}));
rows($('byClient'), Object.entries(s.clients ?? {}));
rows($('byDay'), Object.entries(s.newUsersByDay ?? {}).sort().reverse());
