// Live version: Supabase for records and Microsoft login, SharePoint for photo files.
window.App = window.App || {};
{
  let sb = null; const urls = new Map();
  const un = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  // Supabase returns at most 1,000 rows per request, so read in pages.
  const all = async (table, build = q => q, order = 'id') => { const out = []; for (let from = 0; ; from += 1000) {
    const rows = un(await build(sb.from(table).select('*')).order(order).range(from, from + 999)); out.push(...rows); if (rows.length < 1000) return out; } };
  const photoApi = async (query, options = {}) => {
    const { data: { session } } = await sb.auth.getSession(); if (!session) throw new Error('Please sign in again.');
    const r = await fetch(`${App.config.supabaseUrl}/functions/v1/photos${query}`, { ...options,
      headers: { Authorization: 'Bearer ' + session.access_token, apikey: App.config.supabasePublishableKey } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The photo service did not respond. Try again.');
    return r; };
  App.liveStore = {
    demo: false,
    async init() {
      sb = supabase.createClient(App.config.supabaseUrl, App.config.supabasePublishableKey, { auth: { flowType: 'pkce' } });
      const { data: { session } } = await sb.auth.getSession(); if (!session) return null;
      const me = un(await sb.rpc('whoami')); const row = Array.isArray(me) ? me[0] : me;
      if (row?.id) return row;
      const email = session.user.email; await sb.auth.signOut();
      throw new Error(`${email} is not on the user list. Ask an administrator to add exactly that address.`);
    },
    async signIn() {
      try { sessionStorage.setItem('return', location.hash); } catch { /* optional */ }
      // prompt=login asks for the password every time, so on a shared tablet nobody signs as someone else.
      un(await sb.auth.signInWithOAuth({ provider: 'azure', options: { scopes: 'email', redirectTo: location.origin + location.pathname, queryParams: { prompt: 'login' } } }));
    },
    async signOut() { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); await sb.auth.signOut({ scope: 'local' }); },
    async base() {
      const [units, projects, types, items, users, settings] = await Promise.all([all('unit_overview', q => q, 'unit_id'), all('projects'),
        all('unit_types', q => q.order('sort')), all('checklist_items', q => q.order('sort')), all('app_users'), all('settings')]);
      return { units, projects, types, items, users, settings: settings[0] };
    },
    async unit(id) {
      const get = (t, order) => all(t, q => q.eq('unit_id', id), order);
      const unit = un(await sb.from('units').select('*').eq('id', id).maybeSingle()); if (!unit) return null;
      const [project, inspection, results, photos, signoffs, exceptions, shipments, history, activity] = await Promise.all([
        sb.from('projects').select('*').eq('id', unit.project_id).single().then(un), sb.from('inspections').select('*').eq('unit_id', id).maybeSingle().then(un),
        get('inspection_results', 'sort'), get('photos', 'at'), get('signoffs', 'signed_at'), get('exceptions', 'at'), get('shipments', 'recorded_at'), get('date_history', 'at'), get('activity', 'id')]);
      return { unit, project, inspection, results, photos, signoffs, exceptions, shipment: shipments.find(s => !s.voided_at) || null, history, activity };
    },
    async call(name, args) { return un(await sb.rpc(name, args)); },
    async addPhoto(unit, result, kind, blob) { const f = new FormData(); f.set('unit', unit); f.set('kind', kind); if (result) f.set('result', result); f.set('file', blob, 'photo.jpg');
      await photoApi('', { method: 'POST', body: f }); },
    async photoUrl(p) { if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(await (await photoApi('?id=' + p.id)).blob())); return urls.get(p.id); },
    async backup() { const out = { exported_at: new Date().toISOString() };
      for (const t of ['app_users', 'settings', 'unit_types', 'checklist_items', 'projects', 'units', 'date_history', 'inspections', 'inspection_results', 'photos', 'signoffs', 'exceptions', 'shipments', 'activity']) out[t] = await all(t);
      return out; },
  };
}
