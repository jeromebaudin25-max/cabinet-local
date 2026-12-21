import { h, api, safe, toast, frDate, money, form, today, put } from '../ui.js';

/** Formulaire de saisie d'une consultation (création ou modification). */
export async function consultationEditor(c, { onSaved, onCancel }) {
  const [lieux, methodes, protocoles, devises] = await Promise.all([
    api('listParam', 'lieux'), api('listParam', 'methodes'), api('listParam', 'protocoles'), api('listParam', 'devises'),
  ]);
  const lieuById = new Map(lieux.map((l) => [l.id, l]));
  const deviseById = new Map(devises.map((d) => [d.id, d]));
  const defaultDevise = (devises.find((d) => d.par_defaut) || devises[0] || { code: 'EUR' }).code;

  const values = {
    devise_code: c.devise_code || deviseFromLieu(c.lieu_id) || defaultDevise,
    tarif: c.tarif ?? tarifFromLieu(c.lieu_id),
    ...c,
  };
  if (!values.devise_code) values.devise_code = defaultDevise;

  function deviseFromLieu(id) {
    const l = lieuById.get(Number(id));
    return l && l.devise_id && deviseById.get(l.devise_id) ? deviseById.get(l.devise_id).code : null;
  }
  function tarifFromLieu(id) {
    const l = lieuById.get(Number(id));
    return l && l.tarif != null ? l.tarif : null;
  }

  const methodeOptions = methodes.filter((m) => m.actif || m.libelle === c.methode).map((m) => ({ value: m.libelle, label: m.libelle }));
  if (c.methode && !methodeOptions.some((o) => o.value === c.methode)) methodeOptions.push({ value: c.methode, label: c.methode });
  const protoOptions = protocoles.map((p) => ({ value: p.nom, label: p.nom }));
  if (c.protocole && !protoOptions.some((o) => o.value === c.protocole)) protoOptions.push({ value: c.protocole, label: c.protocole });

  const f = form([
    { name: 'date', label: 'Date *', type: 'date' },
    { name: 'lieu_id', label: 'Lieu', type: 'select', numeric: true, options: lieux.filter((l) => l.actif || l.id === c.lieu_id).map((l) => ({ value: l.id, label: l.nom })) },
    { name: 'methode', label: 'Méthode', type: 'select', options: methodeOptions },
    { name: 'protocole', label: 'Protocole', type: 'select', options: protoOptions },
    { name: 'duree_minutes', label: 'Durée (minutes)', type: 'number' },
    { name: 'tarif', label: 'Tarif TTC', type: 'number', step: '0.01' },
    { name: 'devise_code', label: 'Devise', type: 'select', options: devises.filter((d) => d.actif || d.code === c.devise_code).map((d) => ({ value: d.code, label: `${d.code} (${d.symbole})` })) },
    { name: 'problematique', label: 'Problématique traitée', wide: true },
    { name: 'compte_rendu', label: 'Compte rendu de séance', type: 'textarea', wide: true, rows: 10 },
    { name: 'preconisations', label: 'Préconisations', type: 'textarea', wide: true, rows: 4 },
    { name: 'memo', label: 'Mémo / à prévoir', type: 'textarea', wide: true, rows: 3 },
  ], values);

  // Le lieu propose sa devise et son tarif par défaut.
  f.inputs.lieu_id.input.addEventListener('change', (e) => {
    const d = deviseFromLieu(e.target.value);
    if (d) f.inputs.devise_code.input.value = d;
    const t = tarifFromLieu(e.target.value);
    if (t != null && !f.inputs.tarif.input.value) f.inputs.tarif.input.value = t;
  });

  const save = () => safe(async () => {
    const data = { ...f.read(), id: c.id, patient_id: c.patient_id };
    if (!data.date) throw new Error('La date est obligatoire.');
    await api('saveConsultation', data);
    toast('Consultation enregistrée');
    onSaved && onSaved();
  });
  const del = () => safe(async () => {
    if (!confirm('Supprimer cette consultation ?')) return;
    await api('deleteConsultation', c.id);
    toast('Consultation supprimée');
    onSaved && onSaved();
  });

  return h('div', { class: 'panel' },
    h('h2', { style: null }, c.id ? `Consultation du ${frDate(c.date)}` : 'Nouvelle consultation'),
    f.el,
    h('div', { class: 'toolbar', style: null },
      h('button', { class: 'primary', onclick: save }, 'Enregistrer'),
      h('button', { onclick: onCancel }, 'Annuler'),
      h('span', { class: 'spacer' }),
      c.id ? h('button', { class: 'danger', onclick: del }, 'Supprimer') : null));
}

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
