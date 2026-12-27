import { h, api, safe, toast, frDate, money, put, jaugeFranchise } from '../ui.js';

const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function periode(kind) {
  const now = new Date();
  if (kind === 'mois') return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 0)];
  if (kind === 'annee') return [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear(), 11, 31)];
  // mois précédent
  return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)];
}

// Les filtres restent d'une visite à l'autre de l'écran.
const state = { kind: 'precedent', from: null, to: null, lieuId: '', statut: '', q: '' };

export async function renderFactures(view) {
  const lieux = await api('listParam', 'lieux');
  const franchise = await api('etatFranchise');
  if (!state.from) [state.from, state.to] = periode('precedent').map(iso);

  const fromI = h('input', { type: 'date', value: state.from });
  const toI = h('input', { type: 'date', value: state.to });
  const lieuS = h('select', {}, h('option', { value: '' }, 'Tous les cabinets'), lieux.map((l) => h('option', { value: String(l.id) }, l.nom)));
  lieuS.value = state.lieuId;
  const statutS = h('select', {}, h('option', { value: '' }, 'Tous les statuts'), h('option', { value: 'validee' }, 'Validées'), h('option', { value: 'brouillon' }, 'Brouillons (non numérotées)'));
  statutS.value = state.statut;
  const q = h('input', { type: 'search', placeholder: 'N°, patient…', value: state.q });
  const presets = h('div', { class: 'presets' },
    [['precedent', 'Mois précédent'], ['mois', 'Mois en cours'], ['annee', 'Année en cours']].map(([k, label]) =>
      h('button', { class: state.kind === k ? 'active' : '', onclick: () => { state.kind = k; [state.from, state.to] = periode(k).map(iso); fromI.value = state.from; toI.value = state.to; load(); } }, label)));

  const checkAll = h('input', { type: 'checkbox' });
  const tbody = h('tbody');
  const summary = h('span', { class: 'muted' });
  const modeS = h('select', {}, h('option', { value: 'un' }, 'Un seul PDF'), h('option', { value: 'separes' }, 'Un PDF par facture'));
  modeS.value = localStorage.getItem('factures_mode') || 'un';
  modeS.addEventListener('change', () => localStorage.setItem('factures_mode', modeS.value));
  const exportBtn = h('button', { class: 'primary' }, 'Éditer en PDF');
  const result = h('div');
  let rows = [];
  const checked = new Set();

  const updateSummary = () => {
    const sel = rows.filter((r) => checked.has(r.id));
    const totals = {};
    for (const r of sel) totals[r.devise_code] = (totals[r.devise_code] || 0) + r.total_ttc;
    const brouillons = sel.filter((r) => r.statut === 'brouillon').length;
    summary.textContent = `${sel.length} / ${rows.length} facture(s) sélectionnée(s) · ${Object.entries(totals).map(([d, v]) => money(v, d)).join(' + ') || '0'}`
      + (brouillons ? ` · ${brouillons} brouillon(s) seront numérotés` : '');
    exportBtn.disabled = sel.length === 0;
    checkAll.checked = sel.length && sel.length === rows.length;
  };

  const load = () => safe(async () => {
    state.from = fromI.value || null;
    state.to = toI.value || null;
    state.lieuId = lieuS.value;
    state.statut = statutS.value;
    state.q = q.value;
    [...presets.children].forEach((b, i) => b.classList.toggle('active', ['precedent', 'mois', 'annee'][i] === state.kind));
    rows = await api('listFactures', { from: state.from, to: state.to, lieuId: state.lieuId ? Number(state.lieuId) : null, statut: state.statut || null, q: state.q });
    checked.clear();
    rows.forEach((r) => checked.add(r.id));
    tbody.replaceChildren(...rows.map((r) => {
      const cb = h('input', { type: 'checkbox', checked: true });
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('change', () => { cb.checked ? checked.add(r.id) : checked.delete(r.id); updateSummary(); });
      const reste = r.total_ttc - r.paye;
      return h('tr', { class: 'clickable', title: 'Ouvrir le PDF', onclick: () => safe(() => window.cab.factures.ouvrir(r.id)) },
        h('td', {}, cb),
        h('td', {}, frDate(r.date)),
        h('td', {}, r.numero || h('span', { class: 'badge alt' }, 'Brouillon')),
        h('td', {}, h('strong', {}, r.nom || ''), ' ', r.prenom || ''),
        h('td', {}, r.destinataire_nom || ''),
        h('td', {}, r.lieu || ''),
        h('td', {}, r.modes || ''),
        h('td', { class: 'num' }, money(r.total_ttc, r.devise_code)),
        h('td', { class: 'num' }, reste > 0.005 ? h('span', { class: 'error' }, `reste ${money(reste, r.devise_code)}`) : 'réglée'));
    }));
    updateSummary();
  });

  checkAll.addEventListener('change', () => {
    for (const r of rows) checkAll.checked ? checked.add(r.id) : checked.delete(r.id);
    for (const cb of tbody.querySelectorAll('input[type=checkbox]')) cb.checked = checkAll.checked;
    updateSummary();
  });
  for (const el of [fromI, toI]) el.addEventListener('change', () => { state.kind = ''; load(); });
  for (const el of [lieuS, statutS]) el.addEventListener('change', load);
  let t = null;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });

  exportBtn.addEventListener('click', () => safe(async () => {
    const ids = rows.filter((r) => checked.has(r.id)).map((r) => r.id);
    const brouillons = rows.filter((r) => checked.has(r.id) && r.statut === 'brouillon').length;
    if (brouillons && !confirm(`${brouillons} facture(s) en brouillon vont recevoir un numéro définitif et ne seront plus modifiables. Continuer ?`)) return;
    const lieu = lieux.find((l) => String(l.id) === state.lieuId);
    const d = state.from ? new Date(state.from + 'T00:00:00') : null;
    const sameMonth = state.from && state.to && state.from.slice(0, 7) === state.to.slice(0, 7);
    const nom = ['Factures', lieu ? lieu.code || lieu.nom : null, sameMonth && d ? `${MOIS[d.getMonth()]} ${d.getFullYear()}` : `${frDate(state.from).replace(/\//g, '-')} au ${frDate(state.to).replace(/\//g, '-')}`].filter(Boolean).join(' - ');
    exportBtn.disabled = true;
    exportBtn.textContent = 'Création des PDF…';
    try {
      const r = await window.cab.factures.exporter({ ids, mode: modeS.value, valider: true, nomFichier: nom });
      if (!r) return;
      toast(`${r.fichiers.length} fichier(s) PDF créé(s)`);
      result.replaceChildren(h('div', { class: 'panel' },
        h('p', {}, `${ids.length} facture(s) éditée(s) dans ${r.fichiers.length} fichier(s)${r.validees ? `, dont ${r.validees} numérotée(s) à l'instant` : ''}.`),
        h('p', { class: 'muted' }, r.dossier),
        h('button', { onclick: () => window.cab.factures.openFolder(r.dossier) }, 'Ouvrir le dossier')));
      await load();
    } finally {
      exportBtn.textContent = 'Éditer en PDF';
      updateSummary();
    }
  }));

  put(view,
    h('h1', {}, 'Factures'),
    franchise.active ? jaugeFranchise(franchise) : null,
    h('div', { class: 'toolbar' }, presets, h('span', {}, 'Du'), h('div', {}, fromI), h('span', {}, 'au'), h('div', {}, toI)),
    h('div', { class: 'toolbar' }, h('div', {}, lieuS), h('div', {}, statutS), h('div', {}, q),
      h('span', { class: 'spacer' }), h('div', {}, modeS), exportBtn),
    h('div', { class: 'toolbar' }, summary),
    result,
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, checkAll), h('th', {}, 'Date'), h('th', {}, 'N°'), h('th', {}, 'Patient'),
        h('th', {}, 'Facturé à'), h('th', {}, 'Cabinet'), h('th', {}, 'Mode'), h('th', { class: 'num' }, 'TTC'), h('th', { class: 'num' }, 'Règlement'))),
      tbody)));
  await load();
}
