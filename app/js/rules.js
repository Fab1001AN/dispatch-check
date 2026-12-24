// Shared date and status rules. The database enforces its own copy of the dispatch rules.
window.App = window.App || {};
{
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const weekend = s => [0, 6].includes(parse(s).getDay());
  // Moves n business days (Monday to Friday). Statutory holidays are not known to the app.
  const addBusiness = (s, n) => { const step = n < 0 ? -1 : 1; let left = Math.abs(n);
    while (left) { s = addDays(s, step); if (!weekend(s)) left--; } return s; };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

  // Where a unit stands against the calendar
  const timing = (u, set, now = today()) => {
    if (u.status === 'Dispatched') return 'dispatched';
    if (u.ship_date < now) return 'overdue';
    if (u.status !== 'Inspection complete' && addBusiness(u.ship_date, -set.lead_days) <= now) return 'due';
    if (u.ship_date === now) return 'today';
    if (daysBetween(now, u.ship_date) <= set.soon_days) return 'soon';
    return 'later';
  };
  const needsInspection = (u, set) => !u.archived && !['Dispatched', 'Inspection complete'].includes(u.status)
    && addBusiness(u.ship_date, -set.lead_days) <= today();

  // Signed off, but shipping day has come (or gone) with no dispatch recorded.
  const needsDispatch = u => !u.archived && u.status === 'Inspection complete' && u.ship_date <= today();

  // Everything still standing between a unit and dispatch. b = one unit's full record.
  const blockers = b => {
    const out = [], live = b.photos.filter(p => !p.removed_at), add = (key, label) => out.push({ key, label });
    if (!b.inspection) add('insp:none', 'Inspection not started');
    for (const r of b.results) {
      if (!r.result && r.required) add(`item:${r.id}:missing`, 'Not checked: ' + r.label);
      if (r.result === 'attention') add(`item:${r.id}:attention`, 'Needs attention: ' + r.label);
    }
    if (!b.signoffs.some(s => !s.voided_at)) add('signoff', 'Inspection not signed off');
    if (!live.some(p => p.kind === 'loaded')) add('loaded', 'Photo of the loaded unit missing');
    const ok = new Set(b.exceptions.filter(e => e.active).flatMap(e => e.keys));
    return out.map(x => ({ ...x, covered: ok.has(x.key) }));
  };
  const blocksSignoff = x => !x.covered && /^item:/.test(x.key);
  // Every project number starts with TM: "1020", "tm1020" and "TM-1020" all become "TM 1020". The database does the same.
  const projectNumber = v => { const n = String(v ?? '').trim().replace(/^tm(?=[\s\-_\d]|$)[\s\-_]*/i, ''); return n ? 'TM ' + n : ''; };
  // How a unit is shown everywhere: order number, then unit, such as "TM 1020 AHU-2".
  // If someone typed the order number into the unit as well, it is not shown twice.
  const unitName = (number, unit) => { const bare = number.replace(/^TM /i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return `${number} ${unit.replace(new RegExp(`^(tm[\\s_-]*)?${bare}[\\s-]+`, 'i'), '') || unit}`; };
  const rank = { viewer: 0, shipper: 1, manager: 2, admin: 3 };
  App.rules = { projectNumber, unitName, iso, parse, today, addDays, addBusiness, daysBetween, timing, needsInspection, needsDispatch, blockers, blocksSignoff,
    can: (me, min) => !!me && rank[me.role] >= rank[min] };
}
