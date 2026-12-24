// Screens and actions. Every value from data passes through esc() before it reaches the page.
{
  const R = App.rules, store = App.store = App.config.supabaseUrl ? App.liveStore : App.demoStore;
  const $ = s => document.querySelector(s), esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const root = $('#app'), dlg = $('#dlg');
  let me = null, base = null, cur = null, panel = null, busy = false, showMissing = false, onDialog = null, idleAt = Date.now(), seq = 0, taps = 0, waiting = 0, down = false, queue = Promise.resolve();
  const filter = { tab: 'upcoming', q: '', project: '', status: '', from: '', to: '' };

  // ---- small helpers ----
  const fd = s => s ? R.parse(s).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
  const fdt = s => s ? new Date(s).toLocaleString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const local = d => { d = new Date(d - d.getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); };
  const can = r => R.can(me, r), typeNames = ids => base.types.filter(t => ids.includes(t.id)).map(t => t.name).join(', ');
  const nameOf = u => R.unitName(u.project_number, u.unit_number), curName = () => R.unitName(cur.project.number, cur.unit.unit_number);
  const roles = { viewer: 'View-only', shipper: 'Shipper', manager: 'Manager', admin: 'Administrator' };
  const stat = { 'Awaiting inspection': '', 'In progress': 't-prog', 'Inspection complete': 't-done', Dispatched: 't-gone' };
  const tag = (t, c = '') => `<span class="tag ${c}">${esc(t)}</span>`;
  const btn = (label, act, data = {}, cls = '') => `<button type="button" class="${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;
  const field = (label, name, v = '', extra = '', type = 'text') => `<label>${label}<input id="f-${name}" name="${name}" type="${type}" value="${esc(v)}" ${extra}></label>`;
  const area = (label, name, v = '', extra = '') => `<label>${label}<textarea id="f-${name}" name="${name}" maxlength="2000" ${extra}>${esc(v)}</textarea></label>`;
  const toast = m => { $('#toast').textContent = m; clearTimeout(toast.t); toast.t = setTimeout(() => $('#toast').textContent = '', 3500); };
  const route = () => { const m = location.hash.slice(1).match(/^(unit|inspect|dispatch|project)-(.+)$/); return m ? { page: m[1], id: m[2] } : { page: location.hash.slice(1) || 'dashboard' }; };
  const go = h => { if (location.hash === '#' + h) load(); else location.hash = h; };

  const attempt = async (fn, done) => { if (busy) return; busy = true;
    try { await queue; await fn(); if (done) toast(done); } catch (e) { const box = dlg.open && dlg.querySelector('.err'); if (box) box.textContent = e.message; else toast(e.message); } finally { busy = false; } };
  // "Complete" and "N/A" show at once and saves in the background, in order, so quick tapping never loses a check.
  const quickMark = (r, value) => { const args = { p_result: r.id, p_value: value, p_note: r.result === value ? r.note : null }; let failed = '';
    Object.assign(r, { result: value, note: args.p_note }); taps++; waiting++; render();
    queue = queue.then(() => store.call('set_result', args)).catch(e => { failed = e.message; }).then(async () => { waiting--;
      if (failed) toast('Not saved: ' + failed); if (!waiting && me && !panel && !dlg.open) await load(true).catch(e => toast(e.message)); }); };
  const call = (name, args, done) => attempt(async () => { await store.call(name, args); dlg.close(); await load(true); }, done);

  const dialog = (title, body, submit, fn, cls = 'go') => { onDialog = fn;
    dlg.innerHTML = `<form data-form="dialog" class="form" novalidate><h2>${title}</h2>${body}<p class="err" role="alert"></p><div class="bar">${btn(fn ? 'Cancel' : 'Close', 'close')}${fn ? `<button class="${cls}">${submit}</button>` : ''}</div></form>`;
    if (!dlg.open) dlg.showModal(); };

  // ---- loading ----
  async function load(keep) {
    const n = ++seq, r = route(), t = taps; if (!me) return login();
    base = await store.base(); const c = ['unit', 'inspect', 'dispatch'].includes(r.page) ? await store.unit(r.id) : null;
    while (down) await new Promise(ok => setTimeout(ok, 30));   // never redraw under a finger that is mid-tap
    if (n !== seq || !me || t !== taps || (keep && waiting)) return; cur = c; if (!keep) { panel = null; showMissing = false; }
    render(!!keep); if (!keep) scrollTo(0, 0);
  }
  // Updates only what changed, so a refresh never swallows a tap, closes a section or loses typing.
  function patch(a, b) {
    if (a.isEqualNode(b) || (a.dataset?.photo && a.dataset.photo === b.dataset?.photo)) return;
    if (a.nodeName !== b.nodeName || a.childNodes.length !== b.childNodes.length) return a.replaceWith(b);
    if (a.nodeType !== 1) { a.data = b.data; return; }
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && name !== 'open') a.removeAttribute(name);
    for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    const kids = [...b.childNodes]; [...a.childNodes].forEach((k, i) => patch(k, kids[i]));
  }
  function render(keep = true) {
    const r = route(), pages = { dashboard, projects, project, unit, inspect, dispatch, admin };
    const focus = document.activeElement?.id, nav = [['dashboard', 'Dashboard'], ['projects', 'Projects'], ...(can('admin') ? [['admin', 'Admin']] : [])];
    const html = `<header><div class="wrap"><a class="brand" href="#dashboard">Dispatch Check</a><nav aria-label="Main">${nav.map(([k, l]) => `<a href="#${k}" ${r.page === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
      <div class="who"><span>${esc(me.full_name)}<br><span class="small">${roles[me.role]}</span></span>${btn('Switch user', 'signout')}</div></div></header>
      ${store.demo ? `<div class="demo"><div class="wrap"><span>Test version. All records are made up and stay in this browser.</span>${btn('Reset test data', 'reset')}</div></div>` : ''}
      <main class="wrap"><div class="stackv">${(pages[r.page] || dashboard)(r)}</div></main>`;
    if (keep) { const next = root.cloneNode(false); next.innerHTML = html; patch(root, next); } else root.innerHTML = html;
    if (focus && document.activeElement?.id !== focus) document.getElementById(focus)?.focus({ preventScroll: true });
    hydrate();
  }
  const hydrate = () => document.querySelectorAll('img[data-photo]:not([src])').forEach(async i => { const p = cur?.photos.find(x => x.id === i.dataset.photo); if (!p) return;
    try { i.src = await store.photoUrl(p); } catch { i.alt = 'Photo could not be loaded'; } });

  function login(err = '') {
    root.innerHTML = `<div class="login"><div class="l"><h1>Dispatch Check</h1><p>Shipping dates, pre-dispatch inspections and sign-offs for every unit.</p></div><div class="r">${store.demo
      ? `<h2>Choose a test user</h2><p class="soft">Each role can do different things. The live version uses Microsoft login instead.</p>${store.people().map(u => btn(`<span>${esc(u.full_name)}</span><span class="soft small">${roles[u.role]}</span>`, 'signin', { id: u.id })).join('')}`
      : `<h2>Sign in</h2><p class="soft">Use your own Microsoft work account. Your sign-offs are recorded under that name.</p>${btn('Sign in with Microsoft', 'signin', {}, 'go')}`}<p class="err" role="alert">${esc(err)}</p></div></div>`;
  }

  // ---- dashboard ----
  const active = () => base.units.filter(u => !u.archived), T = u => R.timing(u, base.settings);
  const flags = u => [u.items_attention ? tag(u.items_attention + ' needs attention', 't-warn') : '', u.has_exception ? tag('Manager exception', 't-warn') : '', T(u) === 'overdue' ? tag('Overdue', 't-red') : T(u) === 'due' ? tag('Inspection due', 't-warn') : '', R.needsDispatch(u) ? tag('Dispatch not recorded', 't-warn') : ''].join(' ');
  const recordBtn = u => can('shipper') && !u.archived && u.status === 'Inspection complete' ? `<a class="btn go rec" href="#dispatch-${u.unit_id}">Record dispatch</a>` : '';
  function dashboard() {
    const list = active(), t0 = R.today(), open = list.filter(u => u.status !== 'Dispatched'), due = open.filter(u => R.needsInspection(u, base.settings)), rec = open.filter(R.needsDispatch);
    const bays = [{ late: 1, title: 'Overdue', sub: 'Ship date has passed', u: open.filter(u => u.ship_date < t0) }];
    for (let i = 0; i <= base.settings.soon_days; i++) { const d = R.addDays(t0, i), u = open.filter(x => x.ship_date === d), wk = [0, 6].includes(R.parse(d).getDay());
      if (u.length || !wk || !i) bays.push({ now: !i, title: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : R.parse(d).toLocaleDateString('en-CA', { weekday: 'long' }), sub: R.parse(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }), u }); }
    const chip = u => `<div class="lab ${T(u) === 'overdue' ? 'l-over' : T(u) === 'due' || R.needsDispatch(u) ? 'l-due' : ''}"><a href="#unit-${u.unit_id}"><b>${esc(nameOf(u))}</b><small>${esc(u.project_name)}</small><small>${u.date_status === 'confirmed' ? 'Date confirmed' : 'Date tentative'}</small>${tag(u.status, stat[u.status])}</a>${recordBtn(u)}</div>`;
    return `<div class="bar"><h1>Dock schedule</h1>${can('shipper') ? `<div class="row">${btn('New project', 'editproject')}${btn('Add unit', 'newunit', {}, 'go')}</div>` : ''}</div>
      ${rec.length ? `<div class="alert bar"><b>${rec.length} signed-off ${rec.length === 1 ? 'unit has' : 'units have'} reached the shipping date with no dispatch recorded</b>${rec.length === 1 && recordBtn(rec[0]) ? recordBtn(rec[0]) : btn('See which', 'reminder')}</div>` : ''}
      ${due.length ? `<div class="alert bar"><b>${due.length} ${due.length === 1 ? 'unit needs its' : 'units need their'} pre-dispatch inspection</b>${btn('See which', 'reminder')}</div>` : ''}
      <div class="dock" tabindex="0" aria-label="Units by shipping day">${bays.map(b => `<section class="bay ${b.late ? 'late' : ''} ${b.now ? 'now' : ''}"><h3>${b.title}<span>${b.sub}</span></h3>${b.u.map(chip).join('') || '<p class="soft small">None</p>'}</section>`).join('')}</div>
      <section class="card" id="list">${listing()}</section>`;
  }
  const inTab = (u, t) => t === 'archived' ? u.archived : !u.archived && (t === 'all' || (t === 'dispatched' ? u.status === 'Dispatched' : u.status !== 'Dispatched' && (t === 'overdue' ? T(u) === 'overdue' : T(u) !== 'overdue')));
  const filtered = () => base.units.filter(u => { const d = u.status === 'Dispatched' ? R.iso(new Date(u.shipped_at)) : u.ship_date, q = filter.q.toLowerCase().trim();
    return inTab(u, filter.tab) && (!filter.project || u.project_id === filter.project) && (!filter.status || u.status === filter.status) && (!filter.from || d >= filter.from) && (!filter.to || d <= filter.to)
      && (!q || [nameOf(u), u.unit_number, u.serial, u.project_number, u.project_name, u.customer, u.destination, u.carrier, u.bol, u.truck, u.trailer].some(x => x && x.toLowerCase().includes(q))); })
    .sort((a, b) => filter.tab === 'dispatched' ? (a.shipped_at < b.shipped_at ? 1 : -1) : a.ship_date.localeCompare(b.ship_date) || nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }));
  function listing() {
    const tabs = [['upcoming', 'Upcoming'], ['overdue', 'Overdue'], ['dispatched', 'Dispatched'], ['all', 'All'], ...(base.units.some(u => u.archived) ? [['archived', 'Archived']] : [])], opt = (v, l, s) => `<option value="${esc(v)}" ${v === s ? 'selected' : ''}>${esc(l)}</option>`;
    return `<div class="bar"><h2>Units</h2>${btn('Export list (CSV)', 'csv')}</div>
      <div class="tabs">${tabs.map(([k, l]) => `<button type="button" data-act="tab" data-t="${k}" aria-pressed="${filter.tab === k}">${l} (${base.units.filter(u => inTab(u, k)).length})</button>`).join('')}</div>
      <div class="filters">${field('Search', 'q', filter.q, 'data-f="q" placeholder="Unit, project, serial, carrier" autocomplete="off"', 'search')}
        <label>Project<select id="f-project" data-f="project">${opt('', 'All', filter.project)}${base.projects.map(p => opt(p.id, p.number + ' ' + p.name, filter.project)).join('')}</select></label>
        <label>Status<select id="f-status" data-f="status">${opt('', 'All', filter.status)}${Object.keys(stat).map(s => opt(s, s, filter.status)).join('')}</select></label>
        ${field('From', 'from', filter.from, 'data-f="from"', 'date')}${field('To', 'to', filter.to, 'data-f="to"', 'date')}</div><div id="rows">${rows(filtered())}</div>`;
  }
  const rows = us => us.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Unit</th><th>Ships</th><th>Destination</th><th>Status</th><th>Checks</th></tr></thead><tbody>${us.map(u => `<tr>
      <td><a class="u" href="#unit-${u.unit_id}">${esc(nameOf(u))}</a><div class="small soft">${esc(u.project_name)}, ${esc(u.customer)}</div></td>
      <td data-l="Ships">${u.status === 'Dispatched' ? `Shipped ${esc(fdt(u.shipped_at))}<div class="small soft">${esc(u.carrier)}${u.bol ? ', ' + esc(u.bol) : ''}</div>` : `${fd(u.ship_date)}<div class="small soft">${u.date_status === 'confirmed' ? 'Confirmed' : 'Tentative'}</div>`}</td>
      <td data-l="Destination">${esc(u.destination)}</td><td><div class="row">${tag(u.status, stat[u.status])} ${flags(u)}</div>${recordBtn(u)}</td><td data-l="Checks">${u.items_total ? `${u.items_done} of ${u.items_total}` : 'Not started'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="soft">No units match. Change the filters or choose another tab.</p>';
  // Shown at sign-in: dispatches still to record come first, then inspections to do.
  const reminder = () => { const by = (a, b) => a.ship_date.localeCompare(b.ship_date), rec = active().filter(R.needsDispatch).sort(by), due = active().filter(u => R.needsInspection(u, base.settings)).sort(by); if (!rec.length && !due.length) return;
    const line = (u, text, label, h, late) => `<li class="bar"><span><b>${esc(nameOf(u))}</b>, ${esc(u.project_name)}<br><span class="small ${late ? 'err' : 'soft'}">${text}</span></span>${btn(label, 'open', { h })}</li>`, now = R.today();
    dialog('Reminders', `${rec.length ? `<section><h3>Record the dispatch</h3><p class="small soft">These are signed off and due to ship. If they have left, add the carrier details.</p><ul class="log">${rec.map(u => line(u, u.ship_date < now ? `Was due to ship ${fd(u.ship_date)}` : 'Ships today', can('shipper') ? 'Record dispatch' : 'Open', (can('shipper') ? 'dispatch-' : 'unit-') + u.unit_id, u.ship_date < now)).join('')}</ul></section>` : ''}
      ${due.length ? `<section><h3>Pre-dispatch inspection needed</h3><ul class="log">${due.map(u => line(u, `${T(u) === 'overdue' ? 'Overdue since' : 'Ships'} ${fd(u.ship_date)}. ${u.items_total ? `${u.items_done} of ${u.items_total} checks done` : 'Not started'}`, 'Open', 'unit-' + u.unit_id, T(u) === 'overdue')).join('')}</ul></section>` : ''}`); };

  // ---- projects ----
  function projects() { const ps = [...base.projects].sort((a, b) => a.archived - b.archived || b.number.localeCompare(a.number, undefined, { numeric: true }));
    return `<div class="bar"><h1>Projects</h1>${can('shipper') ? btn('Add project', 'editproject', {}, 'go') : ''}</div><section class="card">${ps.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Project</th><th>Customer</th><th>Units</th><th>Dispatched</th></tr></thead><tbody>${ps.map(p => { const us = base.units.filter(u => u.project_id === p.id);
      return `<tr><td><a class="u" href="#project-${p.id}">${esc(p.number)} ${esc(p.name)}</a> ${p.archived ? tag('Archived') : ''}</td><td data-l="Customer">${esc(p.customer)}</td><td data-l="Units">${us.length}</td><td data-l="Dispatched">${us.filter(u => u.status === 'Dispatched').length}</td></tr>`; }).join('')}</tbody></table></div>` : '<p>No projects yet. Add the first one to begin.</p>'}</section>`; }
  function project(r) { const p = base.projects.find(x => x.id === r.id); if (!p) return missing(); const us = base.units.filter(u => u.project_id === p.id).sort((a, b) => a.ship_date.localeCompare(b.ship_date));
    return `<div class="bar"><div><p class="soft">Project ${esc(p.number)}</p><h1>${esc(p.name)}</h1><p>${esc(p.customer)} ${p.archived ? tag('Archived') : ''}</p></div><div class="row">${can('manager') ? btn(p.archived ? 'Restore' : 'Archive', 'archive', { kind: 'project', id: p.id, to: !p.archived }) : ''}${can('shipper') ? btn('Edit', 'editproject', { id: p.id }) + (p.archived || !us.length ? '' : btn('Add unit', 'newunit', { project: p.id }, 'go')) : ''}</div></div>
      <section class="card"><h2>Units</h2>${us.length ? rows(us) : `<p>No units yet. Add the first one to set its shipping date.</p>${can('shipper') && !p.archived ? btn('Add unit', 'newunit', { project: p.id }, 'go') : ''}`}</section><p class="small soft">Project ID ${esc(p.id)}${p.external_ref ? `. Main system reference ${esc(p.external_ref)}` : ''}</p>`; }
  const missing = () => '<h1>Record not found</h1><p>It may have been removed, or the link is wrong.</p><p><a href="#dashboard">Back to the dashboard</a></p>';
  const projectForm = p => dialog(p ? 'Edit project' : 'Add project', `<div class="two">${field('Project number', 'number', p?.number ?? 'TM ', 'placeholder="TM 1020"')}${field('Project name', 'name', p?.name)}</div>${field('Customer name', 'customer', p?.customer)}${field('Main system reference (optional)', 'external_ref', p?.external_ref)}`, 'Save project',
    v => attempt(async () => { const id = await store.call('save_project', { p: { ...v, id: p?.id } }); dlg.close(); go('project-' + id); }, 'Project saved'));
  const unitForm = (u, projectId) => { const ps = base.projects.filter(p => !p.archived); if (!u && !ps.length) return projectForm();
    dialog(u ? 'Edit unit' : 'Add unit', `${u ? '' : `<label>Project<select id="f-project_id" name="project_id">${ps.map(p => `<option value="${p.id}" ${p.id === projectId ? 'selected' : ''}>${esc(p.number)} ${esc(p.name)}</option>`).join('')}</select></label>`}
      <p class="small soft">Enter only the unit, such as AHU-1 or MAU-3. The project number is added in front, so it shows as TM 1020 AHU-1.</p>
      <div class="two">${field('Unit', 'unit_number', u?.unit_number, 'placeholder="AHU-1"')}${field('Serial number (optional)', 'serial', u?.serial)}</div>
      <fieldset style="border:0;padding:0;margin:0"><legend><b>Unit type.</b> Tick all that apply; each adds its own checks.</legend>${base.types.filter(t => t.active || u?.type_ids.includes(t.id)).map(t => `<label class="check"><input type="checkbox" name="type_ids" value="${t.id}" ${u?.type_ids.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}</fieldset>
      <div class="two">${field('Destination', 'destination', u?.destination)}${u ? '' : field('Tentative shipping date', 'ship_date', '', '', 'date')}</div>${area('Notes (optional)', 'notes', u?.notes)}${field('Main system reference (optional)', 'external_ref', u?.external_ref)}`, 'Save unit',
      (v, f) => attempt(async () => { const id = await store.call('save_unit', { p: { ...v, id: u?.id, type_ids: new FormData(f).getAll('type_ids') } }); dlg.close(); go('unit-' + id); }, 'Unit saved')); };

  // ---- unit ----
  const pics = (list, edit) => list.length ? `<div class="pics">${list.map(p => `<button type="button" data-act="photo" data-id="${p.id}" data-edit="${edit ? 1 : ''}" aria-label="Open photo by ${esc(p.by_name)}"><img data-photo="${p.id}" alt="Photo"></button>`).join('')}</div>` : '';
  const livePhotos = () => cur.photos.filter(p => !p.removed_at), title = () => `<p class="soft"><a href="#project-${cur.project.id}">${esc(cur.project.number)} ${esc(cur.project.name)}</a></p>`;
  // One result row, used in the Needs attention, Completed and Not applicable groups
  const rowOf = (r, edit, covered) => { const ph = livePhotos().filter(p => p.result_id === r.id);
    return `<li><div class="bar"><b>${esc(r.label)}</b>${covered ? tag('Exception approved', 't-warn') : ''}</div>${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}${r.had_issue && r.result !== 'attention' && !r.note?.startsWith('Problem:') ? '<p class="small soft">A problem was found here and resolved.</p>' : ''}${pics(ph, edit)}
      ${edit && r.had_issue ? `<div class="row">${r.result === 'attention' ? btn('Mark as fixed', 'fix', { id: r.id }, 'go') : ''}${photoButtons('item', r.id)}</div>` : ''}
      <span class="small soft">${esc(r.group_name)}${r.updated_by ? `, ${esc(r.updated_by)}, ${esc(fdt(r.updated_at))}` : ''}</span></li>`; };
  function unit() {
    if (!cur) return missing(); const u = cur.unit, o = base.units.find(x => x.unit_id === u.id), gone = !!cur.shipment, B = R.blockers(cur), left = B.filter(b => !b.covered), names = Object.keys(stat), at = names.indexOf(o.status);
    const edit = can('shipper') && !gone && !o.archived, signed = cur.inspection?.status === 'signed', open = edit && !!cur.inspection && !signed, S = cur.shipment, g = cur.signoffs.find(s => !s.voided_at);
    const att = cur.results.filter(r => r.result === 'attention'), rest = cur.results.filter(r => !att.includes(r));
    const stop = left.filter(R.blocksSignoff), unchecked = cur.results.filter(r => !r.result && r.required), finished = !!cur.inspection && (!unchecked.length || !stop.length);
    const covered = r => B.some(b => b.covered && b.key.includes(r.id)) && !left.some(b => b.key.includes(r.id));
    const group = (title, list, cls = '') => list.length ? `<section class="card ${cls}"><h2>${title} (${list.length})</h2><ul class="log">${list.map(r => rowOf(r, open, covered(r))).join('')}</ul></section>` : '';
    const exception = can('manager') && !gone && !o.archived && left.length ? btn('Approve an exception', 'exception') : '';
    const next = gone ? '' : !cur.inspection
      ? `<section class="card"><h2>Pre-dispatch inspection</h2>${!edit ? '<p>Not started.</p>' : u.date_status === 'confirmed' ? `<p>The shipping date is confirmed. The inspection is next.</p>${btn('Continue to inspection', 'start', {}, 'go')}` : '<p>Confirm or change the shipping date first. The button to continue then appears here.</p>'}</section>`
      : signed ? `<section class="card"><h2>${left.some(b => b.key !== 'loaded') ? 'Dispatch is blocked' : 'Signed off and ready for dispatch'}</h2>${left.some(b => b.key !== 'loaded') ? `<ul class="need">${left.map(b => `<li>${esc(b.label)}</li>`).join('')}</ul>` : '<p>Next, record the carrier and add a photo of the loaded unit.</p>'}<div class="row">${edit ? `<a class="btn go" href="#dispatch-${u.id}">Record dispatch</a>` : ''}${exception}${can('manager') && !o.archived ? btn('Reopen inspection', 'reopen') : ''}</div></section>`
      : !finished ? `<section class="card"><h2>Inspection in progress: ${o.items_done + o.items_attention} of ${o.items_total} checked</h2><p>${unchecked.length} ${unchecked.length === 1 ? 'check is' : 'checks are'} left.</p><div class="row">${edit ? `<a class="btn go" href="#inspect-${u.id}">Continue inspection</a>` : ''}${exception}</div></section>`
      : `<section class="card"><h2>${stop.length ? 'Not ready for dispatch yet' : 'Inspection finished'}</h2><p>${stop.length ? `Clear ${att.length === 1 ? 'the item' : `all ${att.length} items`} under Needs attention first.` : 'Nothing is outstanding. Mark the unit ready and sign off.'}</p><div class="row">${edit ? `<button type="button" class="go" data-act="sign" ${stop.length ? 'disabled' : ''}>Ready for dispatch</button><a class="btn" href="#inspect-${u.id}">Change answers</a>` : ''}${left.some(b => b.key === 'signoff') || !edit ? '' : `<a class="btn" href="#dispatch-${u.id}">Record dispatch</a>`}${exception}</div></section>`;
    return `<div class="bar"><div>${title()}<h1>${esc(curName())}</h1><p class="row">${esc(cur.project.customer)}, ${esc(u.destination)} ${flags(o)} ${o.archived ? tag('Archived') : ''}</p></div><div class="row">${btn('PDF', 'pdf')}${cur.results.length ? btn('Checklist CSV', 'checkcsv') : ''}</div></div>
      <section class="card"><div class="bar"><div><h2>Shipping date</h2><p class="row" style="margin-top:6px"><span class="big">${fd(u.ship_date)}</span>${tag(u.date_status === 'confirmed' ? 'Confirmed' : 'Tentative', u.date_status === 'confirmed' ? 't-done' : '')}</p></div>
        ${edit ? `<div class="row">${u.date_status === 'tentative' ? btn('Confirm date', 'confirm', {}, 'go') : ''}${btn('Change date', 'redate')}</div>` : ''}</div>
        <details><summary>Date history (${cur.history.length})</summary><ul class="log">${[...cur.history].reverse().map(h => `<li>${{ created: 'Set to', confirmed: 'Confirmed', changed: 'Changed to' }[h.action]} <b>${fd(h.new_date)}</b>${h.action === 'changed' ? `, was ${fd(h.old_date)}` : ''} (${esc(h.new_status)})${h.reason ? `<br>${esc(h.reason)}` : ''}<br><span class="small soft">${esc(h.by_name)}, ${esc(fdt(h.at))}</span></li>`).join('')}</ul></details></section>
      <ol class="steps" style="margin:0;padding:0;list-style:none">${names.map((n, i) => `<li class="${i < at ? 'was' : i === at ? 'is' : ''}" ${i === at ? 'aria-current="step"' : ''}>${n}</li>`).join('')}</ol>
      <div class="cols"><div class="stackv">
      ${gone ? `<section class="card"><h2>Shipment</h2><p class="big">${esc(fdt(S.shipped_at))}</p><dl><dt>Carrier</dt><dd>${esc(S.carrier)}</dd>${[['Truck', S.truck], ['Trailer', S.trailer], ['BOL or tracking', S.bol], ['Notes', S.notes], ['Recorded by', S.recorded_by]].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${pics(livePhotos().filter(p => p.kind === 'loaded'))}${can('manager') ? btn('Undo dispatch', 'undo', {}, 'stop') : ''}</section>` : ''}
      ${att.length && !unchecked.length ? group('Needs attention', att, 'att') + next : next + group('Needs attention', att, 'att')}
      ${g ? `<section class="card"><h2>Sign-off</h2><div class="row"><img class="signed" src="${esc(g.signature)}" alt="Signature of ${esc(g.signer_name)}"><p><b>${esc(g.signer_name)}</b><br>${esc(g.signer_email)}<br>Signed ${esc(fdt(g.signed_at))}</p></div></section>` : ''}
      ${finished ? group('Completed', rest.filter(r => r.result === 'complete')) + group('Not applicable', rest.filter(r => r.result === 'na')) + group('Not checked', rest.filter(r => !r.result)) : ''}
      ${cur.exceptions.length ? `<section class="card"><h2>Manager exceptions</h2><ul class="log">${cur.exceptions.map(e => `<li><b>${esc(e.reason)}</b> ${e.active ? '' : tag('No longer active')}<br>${e.labels.map(esc).join('<br>')}<br><span class="small soft">${esc(e.approved_by)}, ${esc(fdt(e.at))}</span></li>`).join('')}</ul></section>` : ''}
      </div><div class="stackv">
      <section class="card"><div class="bar"><h2>Details</h2>${edit ? btn('Edit', 'editunit') : ''}</div><dl><dt>Type</dt><dd>${esc(typeNames(u.type_ids))}</dd><dt>Serial</dt><dd>${esc(u.serial || 'Not entered')}</dd><dt>Destination</dt><dd>${esc(u.destination)}</dd>${u.notes ? `<dt>Notes</dt><dd>${esc(u.notes)}</dd>` : ''}${u.external_ref ? `<dt>Main system</dt><dd>${esc(u.external_ref)}</dd>` : ''}<dt>Unit ID</dt><dd class="small">${esc(u.id)}</dd></dl>${can('manager') ? btn(u.archived ? 'Restore unit' : 'Archive unit', 'archive', { kind: 'unit', id: u.id, to: !u.archived }) : ''}</section>
      <section class="card"><details><summary>Full activity log (${cur.activity.length})</summary><ul class="log">${[...cur.activity].reverse().map(a => `<li>${esc(a.action)}${a.detail ? `<br><span class="soft">${esc(a.detail)}</span>` : ''}<br><span class="small soft">${esc(a.by_name)}, ${esc(fdt(a.at))}</span></li>`).join('')}</ul></details></section></div></div>`;
  }

  // ---- inspection ----
  // Phones and tablets open their own camera app; computers get a live view inside the page.
  const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
  const picker = (label, kind, result, id, extra = '') => `<label class="btn file">${label}<input type="file" id="${id}" accept="image/*" ${extra} data-kind="${kind}" data-result="${result}" aria-label="${label}"></label>`;
  const uploader = (label, kind, result = '', where = '') => picker(label, kind, result, `file-${where}${result || kind}`);
  const photoButtons = (kind, result = '', where = '') => (touch ? picker('Open camera', kind, result, `cam-${where}${result || kind}`, 'capture="environment"') : btn('Open camera', 'camera', { kind, result })) + (kind === 'item' ? `<span class="under">${uploader('Add photo', kind, result, where)}<small ${where ? 'data-saved' : ''}>Optional, for the record</small></span>` : uploader('Add photo', kind, result, where));
  // Closing a problem asks how it was resolved, and keeps the original note beside the answer.
  const fixing = (r, v) => r.result === 'attention' && v !== 'attention';
  function inspect() {
    if (!cur) return missing(); if (!cur.inspection || cur.inspection.status === 'signed' || cur.shipment || !can('shipper')) return unit();
    const rs = cur.results, n = v => rs.filter(r => v.includes(r.result)).length, done = n(['complete', 'na']), att = n(['attention']), open = R.blockers(cur).filter(b => !b.covered && b.key.endsWith(':missing')).length;
    const item = r => { const ph = livePhotos().filter(p => p.result_id === r.id), p = panel?.id === r.id ? panel : null;
      return `<li class="item ${showMissing && !r.result && r.required ? 'miss' : ''}" id="i-${r.id}"><div class="top"><div class="lbl">${esc(r.label)}${r.required ? '' : ' <span class="soft small">(optional)</span>'}</div><div class="pick" role="group" aria-label="${esc(r.label)}">${[['complete', 'Complete'], ['na', 'N/A'], ['attention', 'Needs attention']].map(([v, l]) => `<button type="button" data-act="mark" data-id="${r.id}" data-v="${v}" aria-pressed="${p ? p.v === v : r.result === v}">${l}</button>`).join('')}</div></div>
        ${p ? `<form class="more" data-form="note" data-id="${r.id}">${fixing(r, p.v) ? `<p class="note">Problem: ${esc(r.note)}</p>` : ''}${area(fixing(r, p.v) ? 'How was this resolved?' : { na: 'Reason (optional)', attention: 'What needs attention?', complete: 'Note (optional)' }[p.v], 'note', fixing(r, p.v) ? '' : r.note)}<div>${pics(ph, true)}</div>${p.v === 'attention' || fixing(r, p.v) ? `<div class="row">${photoButtons('item', r.id)}</div>` : ''}<div class="row"><button class="go">Save</button>${btn('Cancel', 'unpanel')}</div></form>` : `<div class="more">${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}${pics(ph, true)}<div class="row">${r.had_issue ? photoButtons('item', r.id) : uploader(ph.length ? 'Add another photo' : 'Add photo', 'item', r.id)}${r.result ? btn(r.note ? 'Edit note' : 'Add note', 'mark', { id: r.id, v: r.result, note: 1 }) + btn('Clear', 'clear', { id: r.id }) : ''}</div></div>`}</li>`; };
    const groups = [...new Set(rs.map(r => r.group_name))];
    return `<div class="bar"><div>${title()}<h1>${esc(curName())} inspection</h1></div><a class="btn" href="#unit-${cur.unit.id}">Back to unit</a></div>
      <div class="meter"><b>${done} of ${rs.length} done</b>${att ? `, ${att} needs attention` : ''}${rs.length - done - att ? `, ${rs.length - done - att} not checked` : ''}<div class="track"><i style="width:${done / rs.length * 100}%"></i><i class="a" style="width:${att / rs.length * 100}%"></i></div></div>
      ${groups.map(g => `<section><h2>${esc(g)}</h2><ul>${rs.filter(r => r.group_name === g).map(item).join('')}</ul></section>`).join('')}
      <section class="card"><h2>Finish inspection</h2>${open ? `<p>${open} ${open === 1 ? 'check has' : 'checks have'} no answer yet.</p>${btn('Show what is missing', 'missing')}` : `<p>${att ? `Every check has an answer. ${att} ${att === 1 ? 'item needs' : 'items need'} attention, which you will see on the next page.` : 'Every check has an answer.'}</p>${btn('Finish and review', 'finish', {}, 'go')}`}</section>`;
  }
  function signDialog() {
    dialog('Sign off as ready for dispatch', `<p>I inspected ${esc(curName())}, the checklist is accurate, and the unit is ready for dispatch.</p><canvas class="pad" id="pad" aria-label="Draw your signature here"></canvas><div class="bar" style="margin-top:0"><span><b>${esc(me.full_name)}</b><br><span class="small soft">${esc(me.email)}</span></span>${btn('Clear signature', 'clearpad')}</div>`, 'Sign and lock', () => {
      if (pad.len < 60) { dlg.querySelector('.err').textContent = 'Draw your signature first.'; return; } call('sign_inspection', { p_unit: cur.unit.id, p_signature: c.toDataURL('image/png') }, 'Ready for dispatch').then(() => { if (cur?.inspection?.status === 'signed') go('unit-' + cur.unit.id); }); });
    const c = $('#pad'), g = c.getContext('2d'); let last = null; const pad = signDialog.pad = { len: 0, clear() { c.width = 600; c.height = 200; g.lineWidth = 3.5; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#111'; pad.len = 0; } }; pad.clear();
    const at = e => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) * 600 / b.width, (e.clientY - b.top) * 200 / b.height]; };
    c.onpointerdown = e => { e.preventDefault(); c.setPointerCapture(e.pointerId); last = at(e); };
    c.onpointermove = e => { if (!last) return; const p = at(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); pad.len += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p; };
    c.onpointerup = c.onpointercancel = () => last = null;
  }

  // ---- dispatch ----
  let draft = {};
  function dispatch() {
    if (!cur) return missing(); if (cur.shipment || !can('shipper') || cur.unit.archived) return unit();
    const B = R.blockers(cur), left = B.filter(b => !b.covered), ph = livePhotos().filter(p => p.kind === 'loaded'), d = draft.id === cur.unit.id ? draft : (draft = { id: cur.unit.id, shipped_at: local(new Date()) }), hard = left.filter(b => b.key !== 'loaded');
    return `<div class="bar"><div>${title()}<h1>Dispatch ${esc(curName())}</h1><p>${esc(cur.unit.destination)}</p></div><a class="btn" href="#unit-${cur.unit.id}">Back to unit</a></div>
      ${hard.length ? `<div class="alert bad"><b>Dispatch is blocked.</b> ${hard.length === 1 ? esc(hard[0].label) + '.' : hard.length + ' things are outstanding.'} Finish them, or ask a manager to approve an exception. ${can('manager') ? `<div style="margin-top:10px">${btn('Approve an exception', 'exception')}</div>` : ''}</div>` : ''}
      <div class="cols"><form class="card form" data-form="dispatch" novalidate><h2>Shipment details</h2>${field('Actual shipping date and time', 'shipped_at', d.shipped_at, 'data-d', 'datetime-local')}${field('Carrier or trucking company', 'carrier', d.carrier, 'data-d')}
        <p class="soft small">Enter at least one of the next three.</p><div class="two">${field('Truck number', 'truck', d.truck, 'data-d')}${field('Trailer number', 'trailer', d.trailer, 'data-d')}</div>${field('Bill of lading or tracking number', 'bol', d.bol, 'data-d')}${area('Shipment notes (optional)', 'notes', d.notes, 'data-d')}
        <button class="go" ${left.length ? 'disabled' : ''}>Mark as dispatched</button>${left.length && !hard.length ? `<p class="soft">Add a photo of the loaded unit to continue.</p>${can('manager') ? btn('Approve an exception', 'exception') : ''}` : ''}</form>
      <section class="card loadpic"><h2>Photo of the loaded unit</h2><p>Show the unit secured on the truck. It helps if there is ever a freight damage claim.</p>${pics(ph, true)}<div class="row">${photoButtons('loaded')}</div></section></div>`;
  }

  // ---- admin ----
  function admin() {
    if (!can('admin')) return missing(); const s = base.settings, name = id => base.types.find(t => t.id === id)?.name, sets = [null, ...base.types.map(t => t.id)];
    return `<h1>Admin</h1><section class="card"><div class="bar"><h2>Checklist</h2>${btn('Add check', 'edititem', {}, 'go')}</div><p class="soft">Changes apply to inspections started from now on. Past and in-progress inspections keep the checks they started with.</p>
      ${sets.map(id => { const it = base.items.filter(i => i.unit_type_id === id); return `<details ${id ? '' : 'open'}><summary>${id ? esc(name(id)) : 'Every unit'} (${it.filter(i => i.active).length})</summary><ul class="log">${it.map(i => `<li class="bar"><span>${esc(i.label)} ${i.active ? '' : tag('Removed')} ${i.required ? '' : tag('Optional')}<br><span class="small soft">${esc(i.group_name)}</span></span>${btn('Edit', 'edititem', { id: i.id })}</li>`).join('') || '<li class="soft">No checks yet.</li>'}</ul></details>`; }).join('')}</section>
      <div class="cols"><section class="card"><div class="bar"><h2>Users</h2>${btn('Add user', 'edituser')}</div><ul class="log">${[...base.users].sort((a, b) => a.full_name.localeCompare(b.full_name)).map(u => `<li class="bar"><span>${esc(u.full_name)} ${u.active ? '' : tag('No access')}<br><span class="small soft">${esc(u.email)}, ${roles[u.role]}</span></span>${btn('Edit', 'edituser', { id: u.id })}</li>`).join('')}</ul></section>
      <div class="stackv"><form class="card form" data-form="settings"><h2>Reminders</h2>${field('Inspection reminder, business days before shipping', 'lead_days', s.lead_days, 'min="0" max="30"', 'number')}${field('Days shown on the dock schedule', 'soon_days', s.soon_days, 'min="1" max="60"', 'number')}${field('Sign out after minutes without use', 'idle_minutes', s.idle_minutes, 'min="1" max="240"', 'number')}<p class="soft small">Business days are Monday to Friday. Holidays are not taken into account.</p><button class="go">Save settings</button></form>
      <section class="card"><div class="bar"><h2>Unit types</h2>${btn('Add type', 'edittype')}</div><ul class="log">${base.types.map(t => `<li class="bar"><span>${esc(t.name)} ${t.active ? '' : tag('Removed')}</span>${btn('Edit', 'edittype', { id: t.id })}</li>`).join('')}</ul></section>
      <section class="card"><h2>Backup</h2><p>Download every record as one file. ${store.demo ? '' : 'Photos stay in your SharePoint library.'}</p>${btn('Download backup', 'backup')}</section></div></div>`;
  }
  const activeBox = (x, l) => x ? `<label class="check"><input type="checkbox" name="active" ${x.active ? 'checked' : ''}>${l}</label>` : '';
  const flagsOf = (f, ...k) => Object.fromEntries(k.filter(n => f.elements[n]).map(n => [n, f.elements[n].checked]));
  const ask = (t, text, label, fn, cls) => dialog(t, `<p>${text}</p>${area('Reason', 'reason')}`, label, v => fn(v.reason), cls);

  // ---- actions ----
  const acts = {
    close: () => dlg.close(), open: d => { dlg.close(); go(d.h); }, reminder,
    signin: d => attempt(async () => { me = await store.signIn(d.id); if (me) await begin(); }).catch(() => {}),
    signout: () => leave(), reset: () => dialog('Reset test data?', '<p>This removes everything you entered in the test version and brings back the original made-up records.</p>', 'Reset', () => attempt(async () => { await store.reset(); dlg.close(); leave(); })),
    tab: d => { filter.tab = d.t; $('#list').innerHTML = listing(); }, csv: () => attempt(() => App.exports.list(filtered(), typeNames)),
    editproject: d => projectForm(base.projects.find(p => p.id === d.id)), newunit: d => unitForm(null, d.project), editunit: () => unitForm(cur.unit),
    archive: d => call('archive_record', { p_kind: d.kind, p_id: d.id, p_archived: d.to === 'true' }, d.to === 'true' ? 'Archived' : 'Restored'),
    pdf: () => { toast('Preparing the PDF…'); attempt(() => App.exports.pdf(cur, typeNames, fdt, fd, base.units.find(u => u.unit_id === cur.unit.id).status)); }, checkcsv: () => attempt(() => App.exports.checklist(cur)),
    confirm: () => dialog('Confirm shipping date', `<p class="big">${fd(cur.unit.ship_date)}</p>${area('Note (optional)', 'note')}`, 'Confirm date', v => call('confirm_date', { p_unit: cur.unit.id, p_note: v.note }, 'Date confirmed')),
    redate: () => dialog('Change shipping date', `<p>Currently ${fd(cur.unit.ship_date)}.</p>${field('New date', 'date', '', '', 'date')}${area('Reason for the change', 'reason')}<label class="check"><input type="checkbox" name="ok" checked>The new date is confirmed</label>`, 'Change date', (v, f) => call('change_date', { p_unit: cur.unit.id, p_date: v.date || null, p_reason: v.reason, p_confirmed: f.elements.ok.checked }, 'Date changed')),
    start: () => attempt(async () => { await store.call('start_inspection', { p_unit: cur.unit.id }); go('inspect-' + cur.unit.id); }),
    mark: d => { const item = cur.results.find(r => r.id === d.id); if (d.v !== 'attention' && !d.note && !fixing(item, d.v)) { panel = null; return quickMark(item, d.v); } panel = { id: d.id, v: d.v }; render(); $('#f-note')?.focus(); },
    unpanel: () => { panel = null; render(); }, clear: d => call('set_result', { p_result: d.id, p_value: null, p_note: null }),
    missing: () => { showMissing = true; render(); const m = $('.item.miss'); m?.scrollIntoView({ block: 'center' }); },
    finish: () => attempt(async () => { await load(true); go('unit-' + cur.unit.id); }),
    fix: d => { const r = cur.results.find(x => x.id === d.id); dialog('Mark as fixed', `<p><b>${esc(r.label)}</b></p><p class="note">Problem: ${esc(r.note)}</p>${area('How was this fixed?', 'fixed')}<div class="row">${photoButtons('item', r.id, 'dlg-')}</div>`, 'Mark as fixed', v => {
      if (!v.fixed.trim()) { dlg.querySelector('.err').textContent = 'Say how the problem was fixed.'; return; }
      call('set_result', { p_result: r.id, p_value: 'complete', p_note: `Problem: ${r.note}\nResolved: ${v.fixed.trim()}` }, 'Marked as fixed'); }); },
    sign: () => attempt(async () => { await load(true); if (!R.blockers(cur).some(R.blocksSignoff)) signDialog(); }), clearpad: () => signDialog.pad.clear(),
    reopen: () => ask('Reopen inspection', 'The current signature is kept in the history but no longer counts. Approved exceptions end too. The unit must be signed off again.', 'Reopen', r => call('reopen_inspection', { p_unit: cur.unit.id, p_reason: r }, 'Inspection reopened')),
    undo: () => ask('Undo dispatch', 'Use this only if the unit was marked as dispatched by mistake.', 'Undo dispatch', r => call('undo_dispatch', { p_unit: cur.unit.id, p_reason: r }, 'Dispatch undone')),
    exception: () => { const l = R.blockers(cur).filter(b => !b.covered); dialog('Approve an exception', `<p>Tick only what you accept shipping without. Anything new found later will block dispatch again.</p><div>${l.map(b => `<label class="check"><input type="checkbox" name="keys" value="${esc(b.key)}">${esc(b.label)}</label>`).join('')}</div>${area('Reason', 'reason')}`, 'Approve exception', (v, f) => call('approve_exception', { p_unit: cur.unit.id, p_keys: new FormData(f).getAll('keys'), p_reason: v.reason }, 'Exception approved')); },
    photo: async d => { const p = cur.photos.find(x => x.id === d.id), r = cur.results.find(x => x.id === p.result_id); dialog(r ? esc(r.label) : 'Loaded unit', `<img class="full" alt="Photo" data-photo="${p.id}"><p class="soft small">${esc(p.by_name)}, ${esc(fdt(p.at))}</p>${d.edit ? btn('Remove photo', 'rmphoto', { id: p.id }, 'stop') : ''}`); hydrate(); },
    camera: d => camera(d), camclose: () => camBox.close(), snap: d => snap(d),
    rmphoto: d => call('remove_photo', { p_photo: d.id }, 'Photo removed'),
    edititem: d => { const i = base.items.find(x => x.id === d.id); dialog(i ? 'Edit check' : 'Add check', `${field('Check', 'label', i?.label)}<div class="two"><label>Applies to<select id="f-unit_type_id" name="unit_type_id"><option value="">Every unit</option>${base.types.filter(t => t.active || t.id === i?.unit_type_id).map(t => `<option value="${t.id}" ${t.id === i?.unit_type_id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>${field('Group', 'group_name', i?.group_name, 'list="groups"')}</div><datalist id="groups">${[...new Set(base.items.map(x => x.group_name))].map(g => `<option value="${esc(g)}">`).join('')}</datalist><label class="check"><input type="checkbox" name="required" ${!i || i.required ? 'checked' : ''}>Required before sign-off</label>${activeBox(i, 'In use (untick to remove it from new inspections)')}`, 'Save check', (v, f) => call('save_item', { p: { ...v, ...flagsOf(f, 'required', 'active'), id: i?.id } }, 'Checklist updated')); },
    edittype: d => { const t = base.types.find(x => x.id === d.id); dialog(t ? 'Edit unit type' : 'Add unit type', field('Name', 'name', t?.name) + activeBox(t, 'In use'), 'Save type', (v, f) => call('save_type', { p: { ...v, ...flagsOf(f, 'active'), id: t?.id } }, 'Unit type saved')); },
    edituser: d => { const u = base.users.find(x => x.id === d.id); dialog(u ? 'Edit user' : 'Add user', `${field('Name', 'full_name', u?.full_name)}${field('Microsoft work email', 'email', u?.email, '', 'email')}<label>Role<select id="f-role" name="role">${Object.entries(roles).map(([k, l]) => `<option value="${k}" ${k === (u?.role || 'shipper') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${activeBox(u, 'Can sign in')}`, 'Save user', (v, f) => call('save_user', { p: { ...v, ...flagsOf(f, 'active'), id: u?.id } }, 'User saved')); },
    backup: () => attempt(async () => App.exports.save(`dispatch-check-backup-${R.today()}.json`, new Blob([JSON.stringify(await store.backup(), null, 1)], { type: 'application/json' }))),
  };
  const forms = { dialog: (v, f) => onDialog?.(v, f), settings: v => call('save_settings', { p: v }, 'Settings saved'),
    note: (v, f) => { const { id, v: value } = panel, old = cur.results.find(r => r.id === id); attempt(async () => { if (fixing(old, value)) { if (!v.note.trim()) throw new Error('Say how the problem was resolved.'); v.note = `Problem: ${old.note}\nResolved: ${v.note.trim()}`; } await store.call('set_result', { p_result: id, p_value: value, p_note: v.note }); panel = null; await load(true); }); },
    dispatch: v => attempt(async () => { const at = v.shipped_at ? new Date(v.shipped_at).toISOString() : ''; await store.call('dispatch_unit', { p_unit: cur.unit.id, p: { ...v, shipped_at: at } }); draft = {}; go('unit-' + cur.unit.id); }, 'Unit dispatched') };

  const shrink = async file => { let img; try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('This photo format is not supported. Use a JPEG or PNG.'); }
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return new Promise(ok => c.toBlob(ok, 'image/jpeg', .82)); };

  addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) acts[b.dataset.act](b.dataset, b); });
  addEventListener('submit', e => { e.preventDefault(); const f = e.target; forms[f.dataset.form]?.(Object.fromEntries(new FormData(f)), f); });
  addEventListener('input', e => { const f = e.target.dataset?.f; if (f) { filter[f] = e.target.value; $('#rows').innerHTML = rows(filtered()); } if (e.target.matches?.('[data-d]')) draft[e.target.name] = e.target.value; });
  const savePhoto = (file, kind, result) => { toast('Saving photo…'); return attempt(async () => { await store.addPhoto(cur.unit.id, result || null, kind, await shrink(file)); await load(true); const n = dlg.open && dlg.querySelector('[data-saved]'); if (n) n.textContent = 'Photo saved.'; }, 'Photo saved'); };
  addEventListener('change', e => { const i = e.target; if (i.type === 'file' && i.files[0]) savePhoto(i.files[0], i.dataset.kind, i.dataset.result).then(() => i.value = ''); });
  // Live camera view for computers, in its own dialog so an open form underneath keeps what was typed.
  const camBox = $('#cam'); let stream = null;
  camBox.addEventListener('close', () => { stream?.getTracks().forEach(t => t.stop()); stream = null; camBox.innerHTML = ''; });
  async function camera({ kind, result }) {
    const say = m => { const n = camBox.querySelector('.err'); if (n) n.textContent = m; };
    camBox.innerHTML = `<h2>Take a photo</h2><video autoplay playsinline muted aria-label="Live camera view"></video><p class="soft small">The camera is on only while this window is open.</p><p class="err" role="alert"></p><div class="bar">${btn('Cancel', 'camclose')}${btn('Take photo', 'snap', { kind, result }, 'go')}</div>`;
    camBox.showModal(); const v = camBox.querySelector('video'), b = camBox.querySelector('[data-act=snap]'); b.disabled = true;
    try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } } }); if (!camBox.open) return s.getTracks().forEach(t => t.stop());
      stream = s; v.srcObject = s; await v.play(); b.disabled = false; }
    catch (e) { v.hidden = true; say(e?.name === 'NotFoundError' ? 'No camera was found on this device. Close this and use Add photo.' : 'The camera is not available here. Allow camera access if your browser asks, or close this and use Add photo.'); }
  }
  async function snap(d) { const v = camBox.querySelector('video'), c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .9)); camBox.close(); await savePhoto(blob, d.kind, d.result); }
  addEventListener('hashchange', () => { if (dlg.open) dlg.close(); if (camBox.open) camBox.close(); load().catch(e => toast(e.message)); });
  addEventListener('pointerdown', () => down = true, true);
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => setTimeout(() => down = false), true);
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => idleAt = Date.now(), true);

  const begin = async () => { idleAt = Date.now(); await load(); if (route().page === 'dashboard') reminder(); };
  const leave = async () => { me = null; seq++; if (camBox.open) camBox.close(); if (dlg.open) dlg.close(); draft = {}; Object.assign(filter, { tab: 'upcoming', q: '', project: '', status: '', from: '', to: '' }); await store.signOut(); history.replaceState(null, '', location.pathname + location.search); login(); };
  setInterval(() => { if (!me) return; if (Date.now() - idleAt > base.settings.idle_minutes * 6e4) return leave();
    // Pick up other people's changes, but never while someone is typing or signing.
    if (!store.demo && !dlg.open && !panel && !busy && !document.hidden && route().page !== 'admin' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) load(true).catch(() => {}); }, 3e4);

  (async () => { try {
    if (!store.demo) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    me = await store.init(); if (!me) return login();
    let back = null; try { back = sessionStorage.getItem('return'); sessionStorage.removeItem('return'); } catch { /* optional */ } if (back && !location.hash) history.replaceState(null, '', back); await begin();
  } catch (e) { me = null; login(e.message || 'The app could not start. Check your connection and reload.'); } })();
}
