// Test version: made-up data kept in this browser. Follows the same rules as the database.
window.App = window.App || {};
{
  const R = App.rules, id = () => crypto.randomUUID(), now = () => new Date().toISOString();
  const fail = m => { throw new Error(m); };
  const txt = v => (v == null ? '' : String(v)).trim() || null;
  const must = (v, l) => txt(v) || fail(l + ' is required.');
  let S = null, me = null;

  // ---- storage (IndexedDB, because photos are too big for localStorage) ----
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open('dispatch-check', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const kv = async (mode, fn) => { try { const d = await idb(); return await new Promise((ok, no) => {
    const q = fn(d.transaction('kv', mode).objectStore('kv')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); }
    catch { return undefined; } };
  const save = () => kv('readwrite', s => s.put(S, 'state'));

  const sorted = (a, k = 'sort') => [...a].sort((x, y) => (x[k] > y[k]) - (x[k] < y[k]));
  const unit = u => S.units.find(x => x.id === u);
  const shipment = u => S.shipments.find(s => s.unit_id === u && !s.voided_at);
  const log = (action, detail = null, unit_id = null, project_id = null) =>
    S.activity.push({ id: S.activity.length + 1, unit_id, project_id, at: now(), by_name: me.full_name, action, detail });
  const need = min => R.can(me, min) || fail(`Your role (${me ? me.role : 'none'}) cannot do this. It needs: ${min}.`);
  const live = u => { const r = unit(u) || fail('Unit not found.');
    if (r.archived) fail('This unit is archived. Restore it first.');
    if (shipment(u)) fail('This unit is already dispatched, so its record is locked.'); return r; };
  const insp = u => S.inspections.find(i => i.unit_id === u);
  const open = u => { const i = insp(u) || fail('The inspection has not been started.');
    if (i.status === 'signed') fail('The inspection is signed and locked. A manager can reopen it.'); return i; };
  const bundle = u => { const r = unit(u); if (!r) return null; const mine = t => S[t].filter(x => x.unit_id === u);
    return { unit: r, project: S.projects.find(p => p.id === r.project_id), inspection: insp(u) || null,
      results: sorted(mine('results')), photos: mine('photos'), signoffs: mine('signoffs'), exceptions: mine('exceptions'),
      shipment: shipment(u) || null, history: sorted(mine('history'), 'at'), activity: mine('activity') }; };
  const overview = r => { const b = bundle(r.id), s = b.shipment, g = b.signoffs.find(x => !x.voided_at), n = v => b.results.filter(x => v.includes(x.result)).length;
    return { unit_id: r.id, unit_number: r.unit_number, serial: r.serial, destination: r.destination, type_ids: r.type_ids, notes: r.notes,
      ship_date: r.ship_date, date_status: r.date_status, archived: r.archived || b.project.archived, unit_external_ref: r.external_ref,
      project_id: b.project.id, project_number: b.project.number, project_name: b.project.name, customer: b.project.customer, project_external_ref: b.project.external_ref,
      status: s ? 'Dispatched' : b.inspection?.status === 'signed' ? 'Inspection complete' : b.inspection ? 'In progress' : 'Awaiting inspection',
      items_total: b.results.length, items_done: n(['complete', 'na']), items_attention: n(['attention']), has_exception: b.exceptions.some(e => e.active),
      signer_name: g?.signer_name ?? null, signed_at: g?.signed_at ?? null, shipped_at: s?.shipped_at ?? null, carrier: s?.carrier ?? null,
      truck: s?.truck ?? null, trailer: s?.trailer ?? null, bol: s?.bol ?? null, shipment_notes: s?.notes ?? null }; };
  const sync = r => { const i = insp(r.id), fits = c => !c.unit_type_id || r.type_ids.includes(c.unit_type_id);
    S.results = S.results.filter(x => x.unit_id !== r.id || x.result || x.had_issue || S.photos.some(p => p.result_id === x.id)
      || fits(S.items.find(c => c.id === x.item_id)));
    for (const c of S.items) if (c.active && fits(c) && !S.results.some(x => x.unit_id === r.id && x.item_id === c.id))
      S.results.push({ id: id(), inspection_id: i.id, unit_id: r.id, item_id: c.id, group_name: c.group_name, label: c.label,
        required: c.required, sort: c.sort, result: null, note: null, had_issue: false, updated_at: null, updated_by: null }); };
  const history = (u, action, old_date, new_date, new_status, reason) =>
    S.history.push({ id: id(), unit_id: u, action, old_date, new_date, new_status, reason, by_name: me.full_name, at: now() });

  const api = {
    save_project({ p }) { need('shipper');
      const v = { number: must(R.projectNumber(p.number), 'Project number'), name: must(p.name, 'Project name'), customer: must(p.customer, 'Customer name'), external_ref: txt(p.external_ref) };
      if (S.projects.some(x => x.number.toLowerCase() === v.number.toLowerCase() && x.id !== p.id)) fail(`Project number ${v.number} already exists.`);
      if (p.id) { Object.assign(S.projects.find(x => x.id === p.id) || fail('Project not found.'), v); log('Project edited', v.number, null, p.id); return p.id; }
      const n = { id: id(), ...v, archived: false, created_at: now(), created_by: me.full_name }; S.projects.push(n); log('Project created', v.number, null, n.id); return n.id; },
    save_unit({ p }) { need('shipper');
      const v = { unit_number: must(p.unit_number, 'Unit name or number'), destination: must(p.destination, 'Destination'), type_ids: [...(p.type_ids || [])].sort(),
        serial: txt(p.serial), notes: txt(p.notes), external_ref: txt(p.external_ref) };
      if (!v.type_ids.length) fail('Choose at least one unit type.');
      const old = p.id ? live(p.id) : null, project_id = old ? old.project_id : must(p.project_id, 'Project');
      if (S.units.some(x => x.project_id === project_id && x.unit_number.toLowerCase() === v.unit_number.toLowerCase() && x.id !== p.id)) fail(`Unit ${v.unit_number} already exists in this project.`);
      if (old) { const changed = [...old.type_ids].sort().join() !== v.type_ids.join();
        if (changed && insp(p.id)?.status === 'signed') fail('The inspection is signed. A manager must reopen it before the unit type can change.');
        Object.assign(old, v); if (changed && insp(p.id)) sync(old); log('Unit details edited', null, p.id); return p.id; }
      const n = { id: id(), project_id, ...v, ship_date: must(p.ship_date, 'Tentative shipping date'), date_status: 'tentative', archived: false, created_at: now(), created_by: me.full_name };
      S.units.push(n); history(n.id, 'created', null, n.ship_date, 'tentative', null); log('Unit created', v.unit_number, n.id); return n.id; },
    archive_record({ p_kind, p_id, p_archived }) { need('manager'); const k = p_kind === 'project';
      S[k ? 'projects' : 'units'].find(x => x.id === p_id).archived = p_archived;
      log(`${k ? 'Project' : 'Unit'} ${p_archived ? 'archived' : 'restored'}`, null, k ? null : p_id, k ? p_id : null); },
    confirm_date({ p_unit, p_note }) { need('shipper'); const r = live(p_unit);
      if (r.date_status === 'confirmed') fail('This date is already confirmed.');
      r.date_status = 'confirmed'; history(p_unit, 'confirmed', r.ship_date, r.ship_date, 'confirmed', txt(p_note)); log('Shipping date confirmed', r.ship_date, p_unit); },
    change_date({ p_unit, p_date, p_reason, p_confirmed }) { need('shipper'); const r = live(p_unit), why = must(p_reason, 'A reason for the date change'), old = r.ship_date;
      if (!p_date) fail('New date is required.'); if (p_date === old) fail('Choose a different date from the current one.');
      r.ship_date = p_date; r.date_status = p_confirmed ? 'confirmed' : 'tentative';
      history(p_unit, 'changed', old, p_date, r.date_status, why); log('Shipping date changed', `${old} to ${p_date}: ${why}`, p_unit); },
    start_inspection({ p_unit }) { need('shipper'); const r = live(p_unit); if (insp(p_unit)) return insp(p_unit).id;
      if (r.date_status !== 'confirmed') fail('Confirm the shipping date before starting the inspection.');
      const i = { id: id(), unit_id: p_unit, checklist_version: S.settings.checklist_version, status: 'open', started_at: now(), started_by: me.full_name };
      S.inspections.push(i); sync(r); if (!S.results.some(x => x.unit_id === p_unit)) fail('The checklist is empty. An administrator must add items first.');
      log('Inspection started', null, p_unit); return i.id; },
    set_result({ p_result, p_value, p_note }) { need('shipper'); const r = S.results.find(x => x.id === p_result) || fail('Checklist item not found.'), note = txt(p_note);
      live(r.unit_id); open(r.unit_id);
      if (p_value === 'attention' && !note) fail('A note is required for Needs attention.');
      Object.assign(r, { result: p_value, note, had_issue: r.had_issue || p_value === 'attention', updated_at: now(), updated_by: me.full_name });
      log('Checklist: ' + r.label, ({ complete: 'Complete', na: 'Not applicable', attention: 'Needs attention' }[p_value] || 'Cleared') + (note ? ': ' + note : ''), r.unit_id); },
    sign_inspection({ p_unit, p_signature }) { need('shipper'); live(p_unit); const i = open(p_unit);
      if (!/^data:image\/png;base64,/.test(p_signature || '')) fail('A drawn signature is required.');
      const b = R.blockers(bundle(p_unit)).find(R.blocksSignoff); if (b) fail(`Cannot sign off yet. ${b.label}.`);
      S.signoffs.push({ id: id(), unit_id: p_unit, signer_id: me.id, signer_name: me.full_name, signer_email: me.email, signature: p_signature, signed_at: now(), voided_at: null });
      i.status = 'signed'; log('Inspection signed off', null, p_unit); },
    reopen_inspection({ p_unit, p_reason }) { need('manager'); live(p_unit); const why = must(p_reason, 'A reason');
      if (insp(p_unit)?.status !== 'signed') fail('This inspection is not signed.');
      Object.assign(S.signoffs.find(s => s.unit_id === p_unit && !s.voided_at), { voided_at: now(), voided_by: me.full_name, void_reason: why });
      insp(p_unit).status = 'open'; S.exceptions.forEach(e => { if (e.unit_id === p_unit) e.active = false; }); log('Inspection reopened', why, p_unit); },
    approve_exception({ p_unit, p_keys, p_reason }) { need('manager'); live(p_unit); const why = must(p_reason, 'A reason');
      const b = R.blockers(bundle(p_unit)).filter(x => !x.covered && p_keys.includes(x.key)); if (!b.length) fail('Choose at least one outstanding item to approve.');
      S.exceptions.push({ id: id(), unit_id: p_unit, keys: b.map(x => x.key), labels: b.map(x => x.label), reason: why, approved_by: me.full_name, at: now(), active: true });
      log('Exception approved', `${why} (${b.map(x => x.label).join('; ')})`, p_unit); },
    dispatch_unit({ p_unit, p }) { need('shipper'); live(p_unit); const carrier = must(p.carrier, 'Carrier'), at = must(p.shipped_at, 'Shipping date and time');
      if (new Date(at) > Date.now() + 6e5) fail('The actual shipping time cannot be in the future.');
      if (!txt(p.truck) && !txt(p.trailer) && !txt(p.bol)) fail('Enter a truck number, a trailer number, or a bill of lading or tracking number.');
      const b = R.blockers(bundle(p_unit)).find(x => !x.covered); if (b) fail(`Dispatch is blocked. ${b.label}.`);
      S.shipments.push({ id: id(), unit_id: p_unit, shipped_at: at, carrier, truck: txt(p.truck), trailer: txt(p.trailer), bol: txt(p.bol), notes: txt(p.notes), recorded_at: now(), recorded_by: me.full_name, voided_at: null });
      log('Dispatched', carrier, p_unit); },
    undo_dispatch({ p_unit, p_reason }) { need('manager'); const why = must(p_reason, 'A reason'), s = shipment(p_unit) || fail('This unit is not dispatched.');
      Object.assign(s, { voided_at: now(), voided_by: me.full_name, void_reason: why }); log('Dispatch undone', why, p_unit); },
    remove_photo({ p_photo }) { need('shipper'); const f = S.photos.find(x => x.id === p_photo && !x.removed_at) || fail('Photo not found.');
      live(f.unit_id); if (f.kind === 'item') open(f.unit_id); f.removed_at = now(); f.removed_by = me.full_name; log('Photo removed', f.file_name, f.unit_id); },
    save_item({ p }) { need('admin'); const v = { label: must(p.label, 'Check'), group_name: must(p.group_name, 'Group'), unit_type_id: txt(p.unit_type_id), required: p.required ?? true, active: p.active ?? true };
      const top = a => a.length ? Math.max(...a.map(x => x.sort)) : 0, grp = S.items.filter(x => x.group_name === v.group_name);
      if (p.id) Object.assign(S.items.find(x => x.id === p.id), v); else S.items.push({ id: id(), ...v, sort: top(grp.length ? grp : S.items) + 1 });
      S.settings.checklist_version++; log('Checklist item saved', v.label); },
    save_type({ p }) { need('admin'); const name = must(p.name, 'Unit type');
      if (S.types.some(x => x.name.toLowerCase() === name.toLowerCase() && x.id !== p.id)) fail(`Unit type ${name} already exists.`);
      if (p.id) Object.assign(S.types.find(x => x.id === p.id), { name, active: p.active ?? true }); else S.types.push({ id: id(), name, sort: S.types.length + 1, active: true }); log('Unit type saved', name); },
    save_user({ p }) { need('admin'); const v = { email: must(p.email, 'Email').toLowerCase(), full_name: must(p.full_name, 'Name'), role: must(p.role, 'Role'), active: p.active ?? true };
      if (S.users.some(x => x.email === v.email && x.id !== p.id)) fail(`${v.email} is already on the list.`);
      if (!S.users.some(x => x.id !== p.id && x.role === 'admin' && x.active) && !(v.role === 'admin' && v.active)) fail('At least one active administrator is needed.');
      if (p.id) Object.assign(S.users.find(x => x.id === p.id), v); else S.users.push({ id: id(), ...v }); log('User saved', `${v.email} (${v.role})`); },
    save_settings({ p }) { need('admin'); for (const [k, lo, hi] of [['lead_days', 0, 30], ['soon_days', 1, 60], ['idle_minutes', 1, 240]]) {
      const n = +p[k]; if (!Number.isInteger(n) || n < lo || n > hi) fail(`Enter a whole number from ${lo} to ${hi}.`); S.settings[k] = n; } log('Settings saved'); },
  };
  const run = (name, args) => { const back = structuredClone(S); try { return api[name](args || {}); } catch (e) { S = back; throw e; } };

  // ---- made-up records ----
  const pic = (label, tint) => { if (typeof document === 'undefined') return 'data:image/jpeg;base64,AAAA';
    const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    const box = (f, ...a) => { g.fillStyle = f; g.fillRect(...a); };
    box('#c9ced1', 0, 0, 800, 600); box('#8d9498', 0, 440, 800, 160); box('#6f767a', 170, 440, 480, 22);
    box(tint, 150, 170, 500, 270); box('#00000022', 400, 170, 250, 270);
    for (let i = 0; i < 9; i++) box('#ffffff55', 180, 200 + i * 24, 180, 9);
    box('#ffffffcc', 440, 210, 90, 60); box('#00000055', 610, 280, 10, 50);
    g.fillStyle = '#1b2023'; g.font = '700 30px sans-serif'; g.fillText('Sample photo: ' + label, 30, 560); return c.toDataURL('image/jpeg', .8); };
  const sig = seed => { if (typeof document === 'undefined') return 'data:image/png;base64,AAAA';
    const c = document.createElement('canvas'); c.width = 600; c.height = 200; const g = c.getContext('2d'); g.lineWidth = 4; g.lineCap = 'round'; g.strokeStyle = '#111'; g.beginPath();
    for (let t = 0; t < 1; t += .004) g.lineTo(60 + t * 430 + Math.sin(t * 40 + seed) * 24, 105 + Math.sin(t * (24 + seed) + seed) * 46 * (1 - t * .7)); g.stroke(); return c.toDataURL('image/png'); };

  function build() {
    const [A, B, C, D] = App.seed.types.map(() => id()), T = [A, B, C, D];
    S = { v: 1, projects: [], units: [], history: [], inspections: [], results: [], photos: [], signoffs: [], exceptions: [], shipments: [], activity: [],
      settings: { lead_days: 1, soon_days: 5, idle_minutes: 10, checklist_version: 1 },
      types: App.seed.types.map((name, i) => ({ id: T[i], name, sort: i + 1, active: true })),
      items: App.seed.items.map(([t, group_name, label], i) => ({ id: id(), unit_type_id: t === null ? null : T[t], group_name, label, required: true, sort: (i + 1) * 10, active: true })),
      users: [['Sam', 'shipper'], ['Riley', 'shipper'], ['Morgan', 'manager'], ['PHI', 'admin'], ['Vic', 'viewer']]
        .map(([full_name, role]) => ({ id: id(), full_name, role, active: true, email: full_name.toLowerCase().replace(' ', '.') + '@example.com' })) };
    const who = n => me = S.users[n], t0 = R.today(), day = n => R.addBusiness(t0, n), P = {};
    who(3);
    for (const [k, name, customer] of [['TM 1020', 'Maple Grove School', 'Lakeside School Board'], ['TM 1024', 'Harbour Medical Clinic', 'Harbour Health Group'], ['TM 1031', 'Northgate Warehouse', 'Northgate Logistics']])
      P[k] = api.save_project({ p: { number: k, name, customer } });
    const add = (pr, unit_number, type_ids, destination, ship, serial, notes) => api.save_unit({ p: { project_id: P[pr], unit_number, type_ids, destination, ship_date: day(ship), serial, notes } });
    const tick = (u, n) => { api.start_inspection({ p_unit: u }); S.results.filter(r => r.unit_id === u).sort((a, b) => a.sort - b.sort).slice(0, n)
      .forEach(r => api.set_result({ p_result: r.id, p_value: 'complete' })); };
    const photo = (u, r, label, tint) => S.photos.push({ id: id(), unit_id: u, result_id: r, kind: r ? 'item' : 'loaded', file_name: label + '.jpg', storage_ref: pic(label, tint), at: now(), by_name: me.full_name, removed_at: null });
    const find = (u, s) => S.results.find(r => r.unit_id === u && r.label.startsWith(s));
    const u1 = add('TM 1020', 'RTU-1', [A, C], 'Kingston, ON', -1, 'SN-88120', 'Crane booked on site for the morning.');
    const u2 = add('TM 1020', 'RTU-2', [A, D], 'Kingston, ON', 1, 'SN-88121', null);
    const u3 = add('TM 1020', 'AHU-3', [B], 'Kingston, ON', 1, 'SN-88122', null);
    const u4 = add('TM 1024', 'AHU-1', [B, D], 'Halifax, NS', 0, 'SN-88097', 'Call receiving one hour before arrival.');
    const u5 = add('TM 1024', 'ERV-2', [D], 'Halifax, NS', -4, 'SN-88090', null);
    add('TM 1031', 'MAU-1', [C], 'Barrie, ON', 3, null, null); add('TM 1031', 'MAU-2', [C], 'Barrie, ON', 4, null, null); add('TM 1031', 'RTU-3', [A, C], 'Barrie, ON', 12, null, 'Customer may move this one up.');
    who(0);
    for (const u of [u1, u2, u4, u5]) api.confirm_date({ p_unit: u });
    api.change_date({ p_unit: u3, p_date: day(2), p_reason: 'Customer asked for one more day', p_confirmed: false });
    tick(u1, 11);
    const belt = find(u1, 'Belts'); api.set_result({ p_result: belt.id, p_value: 'attention', p_note: 'Belt is loose. Needs re-tensioning before it ships.' }); photo(u1, belt.id, 'loose belt', '#7f96a3');
    tick(u4, 99); api.sign_inspection({ p_unit: u4, p_signature: sig(1) });
    who(1); tick(u5, 99);
    api.set_result({ p_result: find(u5, 'Belts').id, p_value: 'na', p_note: 'Direct drive' });
    const dent = find(u5, 'No dents'); api.set_result({ p_result: dent.id, p_value: 'attention', p_note: 'Small dent on the left panel' }); photo(u5, dent.id, 'dented panel', '#a39b7f');
    api.set_result({ p_result: dent.id, p_value: 'complete', p_note: 'Problem: Small dent on the left panel\nResolved: Panel replaced and checked' });
    api.sign_inspection({ p_unit: u5, p_signature: sig(3) }); photo(u5, null, 'loaded unit', '#8f7f9c');
    const at = R.parse(day(-4)); at.setHours(10, 20);
    api.dispatch_unit({ p_unit: u5, p: { shipped_at: at.toISOString(), carrier: 'Eastway Freight', truck: 'T-482', trailer: '53-1190', bol: 'BOL-77310', notes: 'Two straps, tarped.' } });
    me = null;
  }

  // Untouched order with three units, for testing from the first step. Also added once to test data saved earlier.
  const START = 'TM 1035', old = { 2041: ['TM 1020', { 'AHU-1': 'AHU-3' }], 2047: ['TM 1024', { 'AHU-3': 'AHU-1', 'ERV-1': 'ERV-2' }], 2052: ['TM 1031', { 'MUA-1': 'MAU-1', 'MUA-2': 'MAU-2', 'RTU-5': 'RTU-3' }], 2060: [START, { 'TEST-1': 'AHU-1' }] };
  const names = { 2041: 'Maple Grove School', 2047: 'Harbour Medical Clinic', 2052: 'Northgate Warehouse', 2060: 'Start Here Test Project' };
  function starter() {
    if (S.starter === 3) return false;
    // Every project number now starts with TM. Saved test projects get it too, unless that number is already taken.
    for (const p of S.projects) { if (names[p.number] === p.name) continue; const n = R.projectNumber(p.number); if (n && n !== p.number && !S.projects.some(x => x !== p && x.number.toLowerCase() === n.toLowerCase())) p.number = n; }
    const seen = S.starter === 2; S.starter = 3; if (seen) return true;
    // Earlier test data: give the sample orders their new numbers and leave everything the tester entered alone.
    for (const [from, [to, units]] of Object.entries(old)) { const p = S.projects.find(x => x.number === from && x.name === names[from]);
      if (!p || S.projects.some(x => x.number === to)) continue; p.number = to;
      for (const [a, b] of Object.entries(units)) { const mine = S.units.filter(u => u.project_id === p.id), u = mine.find(x => x.unit_number === a); if (u && !mine.some(x => x.unit_number === b)) u.unit_number = b; } }
    me = S.users.find(u => u.role === 'admin' && u.active);
    const have = S.projects.find(p => p.number === START); if (have && have.name !== names[2060]) { me = null; return true; }
    const project_id = have ? have.id : api.save_project({ p: { number: START, name: names[2060], customer: 'Sample Customer' } }), type = i => [(S.types.find(t => t.name === App.seed.types[i]) || S.types[0]).id];
    for (const [unit_number, t, days, serial] of [['AHU-1', 1, 1, 'SN-90011'], ['AHU-2', 1, 2, 'SN-90012'], ['MAU-3', 2, 4, 'SN-90013']])
      if (!S.units.some(u => u.project_id === project_id && u.unit_number === unit_number))
        api.save_unit({ p: { project_id, unit_number, type_ids: type(t), destination: 'Toronto, ON', serial, ship_date: R.addBusiness(R.today(), days), notes: 'Nothing has been done on this unit yet.' } });
    me = null; return true;
  }

  // Earlier test data repeated the role in the name, such as "Sam Shipper"
  const shorter = { 'Alex Admin': 'PHI', 'Sam Shipper': 'Sam', 'Riley Shipper': 'Riley', 'Morgan Manager': 'Morgan', 'Vic Viewer': 'Vic' };
  const renamed = () => { const found = S.users.filter(u => shorter[u.full_name]); if (!found.length) return false;
    for (const u of found) { const was = u.email; u.email = shorter[u.full_name].toLowerCase() + '@example.com'; S.signoffs.forEach(g => { if (g.signer_email === was) g.signer_email = u.email; }); }
    for (const list of Object.values(S)) if (Array.isArray(list)) for (const x of list) for (const k in x) if (typeof x[k] === 'string' && shorter[x[k]]) x[k] = shorter[x[k]]; return true; };

  App.demoStore = {
    demo: true,
    async init() { S = await kv('readonly', s => s.get('state')); if (!S || S.v !== 1) build(); if (starter() | renamed()) await save();
      // A page reload (for example after allowing the camera) keeps the same test user.
      try { me = S.users.find(u => u.active && u.id === sessionStorage.getItem('test-user')) || null; } catch { me = null; } return me;  },
    people: () => S.users.filter(u => u.active),
    async signIn(uid) { me = S.users.find(u => u.id === uid); try { sessionStorage.setItem('test-user', uid); } catch { /* optional */ } return me; },
    async signOut() { me = null; try { sessionStorage.removeItem('test-user'); } catch { /* optional */ } },
    async base() { return structuredClone({ units: S.units.map(overview), projects: S.projects, types: sorted(S.types), items: sorted(S.items), users: S.users, settings: S.settings }); },
    async unit(u) { return structuredClone(bundle(u)); },
    async call(name, args) { const r = run(name, args); await save(); return r; },
    async addPhoto(u, result, kind, blob) { need('shipper'); live(u); if (kind === 'item') open(u);
      const data = await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(blob); });
      const file_name = (kind === 'item' ? 'item' : 'loaded') + '-' + Date.now() + '.jpg';
      S.photos.push({ id: id(), unit_id: u, result_id: result, kind, file_name, storage_ref: data, at: now(), by_name: me.full_name, removed_at: null });
      log('Photo added', file_name, u); await save(); },
    async photoUrl(p) { return p.storage_ref; },
    async backup() { need('admin'); return structuredClone(S); },
    async reset() { build(); starter(); await save(); },
  };
}
