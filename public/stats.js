const s = await (await fetch('/api/stats')).json();
const $ = (id) => document.getElementById(id);
$('net').textContent = `T3N ${s.network}`;
$('dids').textContent = s.uniqueDids;
$('active').textContent = s.activeUsers;
$('calls').textContent = s.totalCalls;
$('contract').textContent = s.contract;
const rows = (el, entries) =>
  el.replaceChildren(...entries.map(([k, v]) => {
    const tr = document.createElement('tr');
    for (const x of [k, v]) {
      const td = document.createElement('td');
      td.textContent = x;
      tr.append(td);
    }
    return tr;
  }));
rows($('byFn'), Object.entries(s.calls));
rows($('byDay'), Object.entries(s.newUsersByDay).sort().reverse());
