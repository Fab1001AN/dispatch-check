// CSV and PDF exports
window.App = window.App || {};
{
  const save = async (filename, data) => {
    if (window.claude?.use) { const d = await claude.use('downloads'); if (!d) throw new Error('Downloads are not available in this view.'); await d.save({ filename, data }); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); };
  // A leading = + - @ would run as a formula in Excel, so those cells get an apostrophe.
  const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = rows => new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
  const script = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)?.dataset.ok) return ok(); const s = document.createElement('script'); s.src = src;
    s.onload = () => { s.dataset.ok = 1; ok(); }; s.onerror = () => no(new Error('Could not load the PDF tool.')); document.head.append(s); });
  const toJpeg = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const k = Math.min(1, 1000 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height); ok({ data: c.toDataURL('image/jpeg', .8), w: c.width, h: c.height }); }; i.onerror = () => no(new Error('A photo could not be read.')); i.src = url; });
  const f = s => { if (!s) return ''; const d = new Date(s); return `${App.rules.iso(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };   // sorts correctly in Excel
  const words = { complete: 'Complete', na: 'Not applicable', attention: 'Needs attention' };
  const slug = s => String(s).replace(/[^\p{L}\p{N}._-]+/gu, '-');

  App.exports = {
    words, save,
    list(units, types) { return save(`shipping-list-${App.rules.today()}.csv`, csv([
      ['Project number', 'Project', 'Customer', 'Unit', 'Order and unit', 'Unit type', 'Serial', 'Destination', 'Shipping date', 'Date status', 'Status', 'Items done', 'Items total', 'Needs attention', 'Manager exception', 'Signed by', 'Signed at', 'Shipped at', 'Carrier', 'Truck', 'Trailer', 'BOL or tracking', 'Shipment notes', 'Unit ID', 'Project ID', 'Main system unit ref', 'Main system project ref'],
      ...units.map(u => [u.project_number, u.project_name, u.customer, u.unit_number, App.rules.unitName(u.project_number, u.unit_number), types(u.type_ids), u.serial, u.destination, u.ship_date, u.date_status, u.status, u.items_done, u.items_total, u.items_attention, u.has_exception ? 'Yes' : 'No', u.signer_name, f(u.signed_at), f(u.shipped_at), u.carrier, u.truck, u.trailer, u.bol, u.shipment_notes, u.unit_id, u.project_id, u.unit_external_ref, u.project_external_ref])])); },
    checklist(b) { return save(`checklist-${slug(b.project.number)}-${slug(b.unit.unit_number)}.csv`, csv([['Project number', 'Unit', 'Group', 'Check', 'Result', 'Note', 'Had a problem', 'Photos', 'Checked by', 'Checked at'],
      ...b.results.map(r => [b.project.number, b.unit.unit_number, r.group_name, r.label, words[r.result] || 'Not checked', r.note, r.had_issue ? 'Yes' : 'No', b.photos.filter(p => p.result_id === r.id && !p.removed_at).length, r.updated_by, f(r.updated_at)])])); },
    async pdf(b, types, f, fd, status) {
      await script('vendor/jspdf.umd.min.js'); await script('vendor/jspdf.plugin.autotable.min.js');
      const d = new jspdf.jsPDF({ unit: 'mm', format: 'letter' }), T = s => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\n\x20-\xff]/g, '?');
      let y = 18; const room = n => { if (y + n > 262) { d.addPage(); y = 18; } };
      const head = s => { room(22); d.setFont('helvetica', 'bold').setFontSize(13).setTextColor(11, 63, 140).text(T(s), 14, y); d.setTextColor(0); y += 3; };
      const table = (body, opt = {}) => { d.autoTable({ startY: y, margin: { left: 14, right: 14, bottom: 18 }, theme: 'grid', styles: { fontSize: 9, cellPadding: 1.8, textColor: 20, lineColor: 190 }, headStyles: { fillColor: [11, 63, 140], textColor: 255 }, body: body.map(r => r.map(T)), ...opt }); y = d.lastAutoTable.finalY + 9; };
      const pairs = rows => table(rows.filter(r => r[1]), { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 48 } } });
      d.setFont('helvetica', 'bold').setFontSize(18).text(T(`Shipping record: ${App.rules.unitName(b.project.number, b.unit.unit_number)}`), 14, y); y += 7;
      d.setFont('helvetica', 'normal').setFontSize(10).text(T(`${b.project.number}  ${b.project.name}   |   ${status}${App.store.demo ? '   |   TEST DATA' : ''}`), 14, y); y += 9;
      head('Unit'); pairs([['Customer', b.project.customer], ['Unit type', types(b.unit.type_ids)], ['Serial number', b.unit.serial], ['Destination', b.unit.destination], ['Shipping date', `${fd(b.unit.ship_date)} (${b.unit.date_status})`], ['Notes', b.unit.notes]]);
      head('Shipment'); if (b.shipment) { const s = b.shipment; pairs([['Shipped', f(s.shipped_at)], ['Carrier', s.carrier], ['Truck', s.truck], ['Trailer', s.trailer], ['BOL or tracking', s.bol], ['Notes', s.notes], ['Recorded by', s.recorded_by]]); } else pairs([['Status', 'Not dispatched']]);
      head('Inspection'); if (b.results.length) table(b.results.map(r => [r.group_name, r.label, words[r.result] || 'Not checked', [r.note, r.had_issue && r.result !== 'attention' && !r.note?.startsWith('Problem:') ? 'Problem found and resolved' : ''].filter(Boolean).join('\n'), r.updated_by]), { head: [['Group', 'Check', 'Result', 'Note', 'By']], columnStyles: { 0: { cellWidth: 26 }, 2: { cellWidth: 26 }, 4: { cellWidth: 26 } } }); else pairs([['Status', 'Not started']]);
      const ex = b.exceptions; if (ex.length) { head('Manager exceptions'); table(ex.map(e => [e.labels.join('\n'), e.reason, `${e.approved_by}\n${f(e.at)}${e.active ? '' : '\nNo longer active'}`]), { head: [['Approved without', 'Reason', 'Approved by']] }); }
      const g = b.signoffs.find(s => !s.voided_at); if (g) { room(48); head('Sign-off'); const i = await toJpeg(g.signature); d.addImage(i.data, 'JPEG', 14, y, 66, 66 * i.h / i.w); d.setFont('helvetica', 'normal').setFontSize(10).text(T(`${g.signer_name} (${g.signer_email})\nSigned ${f(g.signed_at)}`), 86, y + 9); y += 66 * i.h / i.w + 8; }
      head('Shipping date history'); table(b.history.map(h => [h.action, h.old_date ? fd(h.old_date) : '', `${fd(h.new_date)} (${h.new_status})`, h.reason, `${h.by_name}\n${f(h.at)}`]), { head: [['Action', 'From', 'To', 'Reason or note', 'By']] });
      const pics = b.photos.filter(p => !p.removed_at); if (pics.length) { room(90); head('Photos'); y += 2; let col = 0, tall = 0;
        for (const p of pics) { const i = await toJpeg(await App.store.photoUrl(p)), k = Math.min(88 / i.w, 70 / i.h), w = i.w * k, h = i.h * k; if (!col) { room(82); tall = 0; }
          d.addImage(i.data, 'JPEG', 14 + col * 96, y, w, h); const r = b.results.find(x => x.id === p.result_id); d.setFont('helvetica', 'normal').setFontSize(8).text(d.splitTextToSize(T(`${r ? r.label : 'Loaded unit'}, ${p.by_name}, ${f(p.at)}`), 86), 14 + col * 96, y + h + 4); tall = Math.max(tall, h + 12); if (col) y += tall; col = 1 - col; } }
      const n = d.getNumberOfPages(); for (let i = 1; i <= n; i++) { d.setPage(i); d.setFontSize(8).setTextColor(110).text(T(`Unit ID ${b.unit.id}   |   Exported ${f(new Date().toISOString())}   |   Page ${i} of ${n}`), 14, 272); d.setTextColor(0); }
      return save(`shipping-record-${slug(b.project.number)}-${slug(b.unit.unit_number)}.pdf`, d.output('blob')); },
  };
}
