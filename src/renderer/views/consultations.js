import { h, api, safe, frDate, money, today, put } from '../ui.js';

/** Liste de toutes les consultations, par période. */
export async function renderConsultations(view) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const from = h('input', { type: 'date', value: `${d.getFullYear()}-${p(d.getMonth() + 1)}-01` });
  const to = h('input', { type: 'date', value: today() });
  const body = h('tbody');
  const totalEl = h('span', { class: 'muted' });

  const load = async () => {
    const rows = await api('listConsultations', { from: from.value || null, to: to.value || null, limit: 5000 });
    const totals = {};
    for (const r of rows) if (r.tarif) totals[r.devise_code || 'EUR'] = (totals[r.devise_code || 'EUR'] || 0) + r.tarif;
    totalEl.textContent = `${rows.length} consultation(s) · ${Object.entries(totals).map(([k, v]) => money(v, k)).join(' + ') || '0'}`;
    body.replaceChildren(...rows.map((r) =>
      h('tr', { class: 'clickable', onclick: () => (location.hash = `#/patients/${r.patient_id}/consultations`) },
        h('td', {}, frDate(r.date)),
        h('td', {}, h('strong', {}, r.nom || ''), ' ', r.prenom || ''),
        h('td', {}, r.methode || ''),
        h('td', {}, r.problematique || ''),
        h('td', {}, r.lieu || ''),
        h('td', { class: 'num' }, money(r.tarif, r.devise_code || 'EUR')))));
  };
  from.addEventListener('change', () => safe(load));
  to.addEventListener('change', () => safe(load));

  put(view, 
    h('h1', {}, 'Consultations'),
    h('div', { class: 'toolbar' },
      h('span', {}, 'Du'), h('div', { style: null }, from), h('span', {}, 'au'), h('div', {}, to), totalEl),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Patient'), h('th', {}, 'Méthode'),
        h('th', {}, 'Problématique'), h('th', {}, 'Lieu'), h('th', { class: 'num' }, 'Tarif'))),
      body)),
  );
  await load();
}
