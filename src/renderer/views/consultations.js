import { h, api, safe, toast, frDate, money, form, today, age, put } from '../ui.js';

/** Formulaire de saisie d'une consultation (création ou modification), avec l'historique du patient à côté. */
export async function consultationEditor(c, { onSaved, onCancel }) {
  const [lieux, methodes, protocoles, devises, modes, patient, historique, etat, reglement] = await Promise.all([
    api('listParam', 'lieux'), api('listParam', 'methodes'), api('listParam', 'protocoles'), api('listParam', 'devises'),
    api('listParam', 'modes_reglement'), api('getPatient', c.patient_id),
    api('historiquePatient', c.patient_id, c.id || null), api('etatReglements', c.patient_id),
    c.id ? api('getReglementConsultation', c.id) : null,
  ]);
  const lieuById = new Map(lieux.map((l) => [l.id, l]));
  const deviseById = new Map(devises.map((d) => [d.id, d]));
  const defaultDevise = (devises.find((d) => d.par_defaut) || devises[0] || { code: 'EUR' }).code;

  function deviseFromLieu(id) {
    const l = lieuById.get(Number(id));
    return l && l.devise_id && deviseById.get(l.devise_id) ? deviseById.get(l.devise_id).code : null;
  }
  function tarifFromLieu(id) {
    const l = lieuById.get(Number(id));
    return l && l.tarif != null ? l.tarif : null;
  }

  // Pour une nouvelle séance, on reprend le tarif, la méthode et le protocole de la précédente.
  const last = historique[0] || {};
  const values = { ...c };
  if (!c.id) {
    values.tarif = tarifFromLieu(c.lieu_id) ?? last.tarif ?? null;
    values.devise_code = deviseFromLieu(c.lieu_id) || last.devise_code || defaultDevise;
    values.methode = last.methode || null;
    values.protocole = last.protocole || null;
  }
  if (!values.devise_code) values.devise_code = defaultDevise;

  const methodeOptions = methodes.filter((m) => m.actif || m.libelle === values.methode).map((m) => ({ value: m.libelle, label: m.libelle }));
  if (values.methode && !methodeOptions.some((o) => o.value === values.methode)) methodeOptions.push({ value: values.methode, label: values.methode });
  const protoOptions = protocoles.map((p) => ({ value: p.nom, label: p.nom }));
  if (values.protocole && !protoOptions.some((o) => o.value === values.protocole)) protoOptions.push({ value: values.protocole, label: values.protocole });

  const f = form([
    { name: 'date', label: 'Date *', type: 'date' },
    { name: 'lieu_id', label: 'Lieu', type: 'select', numeric: true, options: lieux.filter((l) => l.actif || l.id === c.lieu_id).map((l) => ({ value: l.id, label: l.nom })) },
    { name: 'methode', label: 'Méthode', type: 'select', options: methodeOptions },
    { name: 'protocole', label: 'Protocole', type: 'select', options: protoOptions },
    { name: 'duree_minutes', label: 'Durée (minutes)', type: 'number' },
    { name: 'tarif', label: 'Tarif TTC', type: 'number', step: '0.01' },
    { name: 'devise_code', label: 'Devise', type: 'select', options: devises.filter((d) => d.actif || d.code === values.devise_code).map((d) => ({ value: d.code, label: `${d.code} (${d.symbole})` })) },
    { name: 'problematique', label: 'Problématique traitée', wide: true },
    { name: 'compte_rendu', label: 'Compte rendu de séance', type: 'textarea', wide: true, rows: 12 },
    { name: 'preconisations', label: 'Préconisations', type: 'textarea', wide: true, rows: 4 },
    { name: 'memo', label: 'Mémo / à prévoir', type: 'textarea', wide: true, rows: 3 },
  ], values);

  // Règlement de la séance
  const reg = form([
    { section: 'Règlement' },
    { name: 'mode', label: 'Mode de règlement', type: 'select', options: modes.filter((m) => m.actif || (reglement && m.libelle === reglement.mode)).map((m) => ({ value: m.libelle, label: m.libelle })) },
    { name: 'montant', label: 'Montant réglé', type: 'number', step: '0.01' },
    { name: 'date', label: 'Date du règlement', type: 'date' },
    { name: 'num_cheque', label: 'N° de chèque' },
    { name: 'banque', label: 'Banque' },
    { name: 'titulaire', label: 'Titulaire' },
  ], reglement || {});

  // Le lieu propose sa devise et son tarif par défaut.
  f.inputs.lieu_id.input.addEventListener('change', (e) => {
    const d = deviseFromLieu(e.target.value);
    if (d) f.inputs.devise_code.input.value = d;
    const t = tarifFromLieu(e.target.value);
    if (t != null) f.inputs.tarif.input.value = t;
  });
  // Choisir un mode de règlement préremplit le montant et la date.
  reg.inputs.mode.input.addEventListener('change', () => {
    if (!reg.inputs.montant.input.value) reg.inputs.montant.input.value = f.inputs.tarif.input.value;
    if (!reg.inputs.date.input.value) reg.inputs.date.input.value = today();
  });

  const save = () => safe(async () => {
    const data = { ...f.read(), id: c.id, patient_id: c.patient_id };
    if (!data.date) throw new Error('La date est obligatoire.');
    const r = reg.read();
    if (r.mode) data.reglement = r;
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

  const formPanel = h('div', { class: 'panel' },
    h('h2', {}, c.id ? `Consultation du ${frDate(c.date)}` : 'Nouvelle consultation'),
    f.el,
    reg.el,
    h('div', { class: 'toolbar' },
      h('button', { class: 'primary', onclick: save }, 'Enregistrer'),
      h('button', { onclick: onCancel }, 'Annuler'),
      h('span', { class: 'spacer' }),
      c.id ? h('button', { class: 'danger', onclick: del }, 'Supprimer') : null));

  return h('div', { class: 'editor' },
    patientBanner(patient, etat, historique.length),
    h('div', { class: 'split' }, formPanel, historyPanel(historique)));
}

/** Bandeau : nom, âge, nombre de séances et état des règlements. */
function patientBanner(p, etat, nbSeances) {
  const status = etat.aJour
    ? h('span', { class: 'status ok' }, 'Règlements à jour')
    : h('span', { class: 'status ko', title: etat.items.map((i) => `${frDate(i.date)}${i.numero ? ' (' + i.numero + ')' : ''} : ${money(i.reste, i.devise)}`).join('\n') },
        `${etat.items.length} règlement(s) en attente : ${Object.entries(etat.totals).map(([d, v]) => money(v, d)).join(' + ')}`);
  return h('div', { class: 'banner' },
    h('strong', {}, `${p.nom || ''} ${p.prenom || ''}`.trim()),
    p.date_naissance ? h('span', {}, `${age(p.date_naissance)} (né${p.titre === 'Madame' || p.titre === 'Mademoiselle' ? 'e' : ''} le ${frDate(p.date_naissance)})`) : h('span', { class: 'muted' }, 'âge inconnu'),
    p.mineur ? h('span', { class: 'badge' }, 'Mineur') : null,
    h('span', { class: 'muted' }, `${nbSeances} séance(s) précédente(s)`),
    h('span', { class: 'spacer' }),
    status,
    etat.aJour ? null : h('div', { class: 'banner-detail' },
      etat.items.map((i) => h('span', {}, `${frDate(i.date)}${i.numero ? ' · ' + i.numero : ' · séance non réglée'} : ${money(i.reste, i.devise)}`))));
}

/** Historique complet des séances, le plus récent en haut. */
function historyPanel(rows) {
  const search = h('input', { type: 'search', placeholder: 'Chercher dans les séances…' });
  const list = h('div', { class: 'history-list' });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = q
      ? rows.filter((r) => [r.problematique, r.compte_rendu, r.preconisations, r.protocole, r.methode, r.memo].some((t) => t && t.toLowerCase().includes(q)))
      : rows;
    list.replaceChildren(...(shown.length ? shown.map((r) => h('div', { class: 'history-item' },
      h('div', { class: 'history-head' },
        h('strong', {}, frDate(r.date)),
        r.methode ? h('span', { class: 'badge' }, r.methode) : null,
        r.protocole ? h('span', { class: 'badge alt' }, r.protocole) : null,
        h('span', { class: 'spacer' }),
        h('span', { class: 'muted' }, money(r.tarif, r.devise_code || 'EUR'))),
      r.problematique ? h('div', { class: 'history-pb' }, r.problematique) : null,
      r.compte_rendu ? h('div', { class: 'pre' }, r.compte_rendu) : null,
      r.preconisations ? [h('h4', {}, 'Préconisations'), h('div', { class: 'pre' }, r.preconisations)] : null,
      r.memo ? [h('h4', {}, 'Mémo'), h('div', { class: 'pre' }, r.memo)] : null))
      : [h('p', { class: 'muted' }, rows.length ? 'Aucune séance ne correspond.' : 'Première séance de ce patient.')]));
  };
  search.addEventListener('input', draw);
  draw();
  return h('div', { class: 'panel history' }, h('h2', {}, 'Séances précédentes'), search, list);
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
