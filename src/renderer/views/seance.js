import { h, api, safe, toast, frDate, money, form, today, age, put } from '../ui.js';

// Écran de séance en plein écran, sur le modèle de Consult :
// champs compacts en haut, grande zone de compte rendu à gauche,
// honoraires et séances précédentes à droite.

export async function renderSeance(view, patientId, consultId) {
  const c = consultId
    ? await api('getConsultation', consultId)
    : { patient_id: patientId, date: today() };
  if (!c || c.patient_id !== patientId) {
    location.hash = `#/patients/${patientId}`;
    return;
  }
  const [lieux, methodes, protocoles, devises, modes, patient, historique, etat, reglement] = await Promise.all([
    api('listParam', 'lieux'), api('listParam', 'methodes'), api('listParam', 'protocoles'), api('listParam', 'devises'),
    api('listParam', 'modes_reglement'), api('getPatient', patientId),
    api('historiquePatient', patientId, c.id || null), api('etatReglements', patientId),
    c.id ? api('getReglementConsultation', c.id) : null,
  ]);
  if (!c.id) c.lieu_id = patient.lieu_id;

  const lieuById = new Map(lieux.map((l) => [l.id, l]));
  const deviseById = new Map(devises.map((d) => [d.id, d]));
  const defaultDevise = (devises.find((d) => d.par_defaut) || devises[0] || { code: 'EUR' }).code;
  const deviseFromLieu = (id) => {
    const l = lieuById.get(Number(id));
    return l && l.devise_id && deviseById.get(l.devise_id) ? deviseById.get(l.devise_id).code : null;
  };
  const tarifFromLieu = (id) => {
    const l = lieuById.get(Number(id));
    return l && l.tarif != null ? l.tarif : null;
  };

  // Nouvelle séance : on reprend le tarif, la méthode et le protocole de la précédente.
  const last = historique[0] || {};
  const values = { ...c };
  if (!c.id) {
    values.tarif = tarifFromLieu(c.lieu_id) ?? last.tarif ?? null;
    values.devise_code = deviseFromLieu(c.lieu_id) || last.devise_code || defaultDevise;
    values.methode = last.methode || null;
    values.protocole = last.protocole || null;
  }
  if (!values.devise_code) values.devise_code = defaultDevise;

  const opts = (list, current) => {
    const o = list.map((v) => ({ value: v, label: v }));
    if (current && !list.includes(current)) o.push({ value: current, label: current });
    return o;
  };

  const head = form([
    { name: 'date', label: 'Date *', type: 'date' },
    { name: 'lieu_id', label: 'Lieu', type: 'select', numeric: true, options: lieux.filter((l) => l.actif || l.id === c.lieu_id).map((l) => ({ value: l.id, label: l.nom })) },
    { name: 'duree_minutes', label: 'Durée (min)', type: 'number' },
    { name: 'methode', label: 'Méthode', type: 'select', options: opts(methodes.filter((m) => m.actif).map((m) => m.libelle), values.methode) },
    { name: 'protocole', label: 'Protocole', type: 'select', options: opts(protocoles.map((p) => p.nom), values.protocole) },
    { name: 'problematique', label: 'Problématique traitée' },
  ], values);
  head.el.classList.add('compact');

  const cr = h('textarea', { class: 'big', placeholder: 'Détail ou résumé de la consultation…' });
  cr.value = values.compte_rendu || '';
  const preco = h('textarea', { placeholder: 'Préconisations…' });
  preco.value = values.preconisations || '';
  const memo = h('textarea', { placeholder: 'Mémo / à prévoir…' });
  memo.value = values.memo || '';

  // Honoraires
  const hono = form([
    { name: 'tarif', label: 'Montant TTC', type: 'number', step: '0.01' },
    { name: 'devise_code', label: 'Devise', type: 'select', options: devises.filter((d) => d.actif || d.code === values.devise_code).map((d) => ({ value: d.code, label: `${d.code} (${d.symbole})` })) },
  ], values);
  const reg = form([
    { name: 'mode', label: 'Mode de règlement', type: 'select', options: modes.filter((m) => m.actif || (reglement && m.libelle === reglement.mode)).map((m) => ({ value: m.libelle, label: m.libelle })) },
    { name: 'date', label: 'Réglé le', type: 'date' },
    { name: 'montant', label: 'Montant réglé', type: 'number', step: '0.01' },
    { name: 'num_cheque', label: 'N° de chèque' },
    { name: 'banque', label: 'Banque' },
    { name: 'titulaire', label: 'Titulaire' },
  ], reglement || {});
  hono.el.classList.add('compact');
  reg.el.classList.add('compact');
  const chequeFields = ['num_cheque', 'banque', 'titulaire'].map((k) => reg.inputs[k].input.closest('.field'));
  const showCheque = () => chequeFields.forEach((el) => el.classList.toggle('hidden', !/ch[eè]que/i.test(reg.inputs.mode.input.value)));
  showCheque();

  head.inputs.lieu_id.input.addEventListener('change', (e) => {
    const d = deviseFromLieu(e.target.value);
    if (d) hono.inputs.devise_code.input.value = d;
    const t = tarifFromLieu(e.target.value);
    if (t != null) hono.inputs.tarif.input.value = t;
  });
  reg.inputs.mode.input.addEventListener('change', () => {
    if (!reg.inputs.montant.input.value) reg.inputs.montant.input.value = hono.inputs.tarif.input.value;
    if (!reg.inputs.date.input.value) reg.inputs.date.input.value = head.inputs.date.input.value || today();
    showCheque();
  });

  const back = () => (location.hash = `#/patients/${patientId}/consultations`);
  let dirty = false;
  for (const el of [cr, preco, memo]) el.addEventListener('input', () => (dirty = true));

  const save = () => safe(async () => {
    const data = { ...head.read(), ...hono.read(), compte_rendu: cr.value.trim() || null, preconisations: preco.value.trim() || null, memo: memo.value.trim() || null, id: c.id, patient_id: patientId };
    if (!data.date) throw new Error('La date est obligatoire.');
    const r = reg.read();
    if (r.mode) data.reglement = r;
    await api('saveConsultation', data);
    dirty = false;
    toast('Séance enregistrée');
    back();
  });
  const cancel = () => {
    if (dirty && !confirm('Quitter sans enregistrer le compte rendu ?')) return;
    back();
  };
  const del = () => safe(async () => {
    if (!confirm('Supprimer cette séance ? La facture et le règlement qui lui sont liés seront supprimés aussi.')) return;
    await api('deleteConsultation', c.id);
    toast('Séance supprimée');
    back();
  });

  view.classList.add('seance-mode');
  put(view, h('div', { class: 'seance' },
    banner(patient, etat, historique.length, c),
    h('div', { class: 'seance-head panel' }, head.el),
    h('div', { class: 'seance-hono panel' }, h('h3', {}, 'Honoraires'), hono.el, reg.el),
    h('div', { class: 'seance-main' },
      h('label', { class: 'zone-label' }, 'Détail ou résumé de la consultation'), cr,
      h('label', { class: 'zone-label' }, 'Préconisations'), preco),
    h('div', { class: 'seance-side' }, historyTable(historique), h('label', { class: 'zone-label' }, 'Mémo / à prévoir'), memo),
    h('div', { class: 'seance-actions' },
      h('button', { onclick: cancel }, 'Annuler'),
      c.id ? h('button', { class: 'danger', onclick: del }, 'Supprimer') : null,
      h('span', { class: 'spacer' }),
      h('button', { class: 'primary', onclick: save }, 'Enregistrer'))));
  cr.focus();

  // Ctrl+S pour enregistrer
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', () => {
    window.removeEventListener('keydown', onKey);
    view.classList.remove('seance-mode');
  }, { once: true });
}

function banner(p, etat, nb, c) {
  const status = etat.aJour
    ? h('span', { class: 'status ok' }, 'Règlements à jour')
    : h('span', { class: 'status ko', title: etat.items.map((i) => `${frDate(i.date)}${i.numero ? ' (' + i.numero + ')' : ''} : ${money(i.reste, i.devise)}`).join('\n') },
        `${etat.items.length} règlement(s) en attente : ${Object.entries(etat.totals).map(([d, v]) => money(v, d)).join(' + ')}`);
  return h('div', { class: 'seance-banner' },
    h('strong', {}, `${p.nom || ''} ${p.prenom || ''}`.trim()),
    p.date_naissance ? h('span', {}, `${age(p.date_naissance)} (${frDate(p.date_naissance)})`) : h('span', { class: 'muted' }, 'âge inconnu'),
    p.mineur ? h('span', { class: 'badge' }, 'Mineur') : null,
    p.mobile ? h('span', { class: 'muted' }, p.mobile) : null,
    h('span', { class: 'muted' }, c.id ? `Séance du ${frDate(c.date)}` : `Nouvelle séance · ${nb + 1}e`),
    h('span', { class: 'spacer' }),
    status);
}

/** Tableau des séances précédentes ; un clic affiche le détail dessous. */
function historyTable(rows) {
  const detail = h('div', { class: 'history-detail' });
  const search = h('input', { type: 'search', placeholder: 'Chercher dans les séances…' });
  const tbody = h('tbody');
  let selected = null;

  const show = (r, tr) => {
    selected && selected.classList.remove('selected');
    selected = tr;
    tr && tr.classList.add('selected');
    detail.replaceChildren(...(r ? [
      h('div', { class: 'history-head' }, h('strong', {}, frDate(r.date)),
        r.methode ? h('span', { class: 'badge' }, r.methode) : null,
        r.protocole ? h('span', { class: 'badge alt' }, r.protocole) : null,
        h('span', { class: 'spacer' }), h('span', { class: 'muted' }, money(r.tarif, r.devise_code || 'EUR'))),
      r.problematique ? h('div', { class: 'history-pb' }, r.problematique) : null,
      r.compte_rendu ? h('div', { class: 'pre' }, r.compte_rendu) : h('p', { class: 'muted' }, 'Pas de compte rendu.'),
      r.preconisations ? h('h4', {}, 'Préconisations') : null,
      r.preconisations ? h('div', { class: 'pre' }, r.preconisations) : null,
      r.memo ? h('h4', {}, 'Mémo') : null,
      r.memo ? h('div', { class: 'pre' }, r.memo) : null,
    ].filter(Boolean) : [h('p', { class: 'muted' }, 'Première séance de ce patient.')]));
  };

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = q
      ? rows.filter((r) => [r.problematique, r.compte_rendu, r.preconisations, r.protocole, r.methode, r.memo].some((t) => t && t.toLowerCase().includes(q)))
      : rows;
    const trs = shown.map((r) => {
      const tr = h('tr', { class: 'clickable' },
        h('td', {}, frDate(r.date)), h('td', {}, r.methode || ''), h('td', {}, r.protocole || ''), h('td', {}, r.problematique || ''));
      tr.addEventListener('click', () => show(r, tr));
      return tr;
    });
    tbody.replaceChildren(...trs);
    if (shown.length) show(shown[0], trs[0]);
    else show(null, null);
  };
  search.addEventListener('input', draw);
  draw();

  return h('div', { class: 'history-box' },
    h('div', { class: 'history-top' }, h('label', { class: 'zone-label' }, `Séances précédentes (${rows.length})`), search),
    h('div', { class: 'history-table' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Méthode'), h('th', {}, 'Protocole'), h('th', {}, 'Problématique'))),
      tbody)),
    detail);
}
