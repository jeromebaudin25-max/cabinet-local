import { h, api, safe, toast, frDate, age, money, form, today, refresh, put } from '../ui.js';

export async function renderPatients(view) {
  const search = h('input', { class: 'search', type: 'search', placeholder: 'Rechercher un patient (nom, prénom, e-mail, mobile)…' });
  const body = h('tbody');
  const count = h('span', { class: 'muted' });

  let timer = null;
  const load = async () => {
    const rows = await api('listPatients', { q: search.value, limit: 300 });
    body.replaceChildren(
      ...rows.map((p) =>
        h('tr', { class: 'clickable', onclick: () => (location.hash = `#/patients/${p.id}`) },
          h('td', {}, h('strong', {}, p.nom || ''), ' ', p.prenom || ''),
          h('td', {}, frDate(p.date_naissance), p.date_naissance ? h('span', { class: 'muted' }, ` (${age(p.date_naissance)})`) : ''),
          h('td', {}, p.ville || ''),
          h('td', {}, p.mobile || ''),
          h('td', {}, frDate(p.derniere_consultation)),
          h('td', { class: 'num' }, p.nb_consultations || ''),
        )),
    );
    count.textContent = rows.length >= 300 ? '300 premiers résultats, affinez la recherche' : `${rows.length} patient(s)`;
  };
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => safe(load), 200);
  });

  put(view, 
    h('h1', {}, 'Patients'),
    h('div', { class: 'toolbar' },
      search, count, h('span', { class: 'spacer' }),
      h('button', { class: 'primary', onclick: () => (location.hash = '#/patients/new') }, 'Nouveau patient')),
    h('div', { class: 'table-wrap' },
      h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Nom'), h('th', {}, 'Naissance'), h('th', {}, 'Ville'), h('th', {}, 'Mobile'),
          h('th', {}, 'Dernière séance'), h('th', { class: 'num' }, 'Séances'))),
        body)),
  );
  search.focus();
  await load();
}

const PATIENT_FIELDS = (lieux) => [
  { section: 'Identité' },
  { name: 'titre', label: 'Titre', type: 'select', options: ['Madame', 'Monsieur', 'Enfant', 'Mademoiselle'].map((v) => ({ value: v, label: v })) },
  { name: 'nom', label: 'Nom *' },
  { name: 'prenom', label: 'Prénom' },
  { name: 'nom_naissance', label: 'Nom de naissance' },
  { name: 'date_naissance', label: 'Date de naissance', type: 'date' },
  { name: 'profession', label: 'Profession' },
  { name: 'situation_familiale', label: 'Situation familiale' },
  { name: 'nb_enfants', label: "Nombre d'enfants", type: 'number' },
  { section: 'Coordonnées' },
  { name: 'mobile', label: 'Mobile', type: 'tel' },
  { name: 'telephone', label: 'Téléphone', type: 'tel' },
  { name: 'email', label: 'E-mail', type: 'email' },
  { name: 'lieu_id', label: 'Cabinet habituel', type: 'select', numeric: true, options: lieux.map((l) => ({ value: l.id, label: l.nom })) },
  { name: 'adresse1', label: 'Adresse' },
  { name: 'adresse2', label: "Complément d'adresse" },
  { name: 'cp', label: 'Code postal' },
  { name: 'ville', label: 'Ville' },
  { name: 'pays', label: 'Pays' },
  { section: 'Situation et facturation' },
  { name: 'consentement_rgpd', label: 'Consentement RGPD recueilli', type: 'checkbox' },
  { name: 'mineur', label: 'Patient mineur', type: 'checkbox' },
  { name: 'responsable_nom', label: 'Responsable légal' },
  { name: 'responsable_lien', label: 'Lien avec le patient' },
  { name: 'payeur_nom', label: 'Facture adressée à (si différent)' },
  { name: 'payeur_adresse1', label: 'Adresse de facturation' },
  { name: 'payeur_adresse2', label: 'Complément' },
  { name: 'payeur_cp', label: 'Code postal' },
  { name: 'payeur_ville', label: 'Ville' },
  { section: 'Médecin traitant' },
  { name: 'medecin_nom', label: 'Médecin traitant' },
  { name: 'medecin_specialite', label: 'Spécialité' },
  { name: 'medecin_telephone', label: 'Téléphone du médecin' },
  { name: 'medecin_email', label: 'E-mail du médecin' },
  { section: 'Notes' },
  { name: 'motif', label: 'Motif / problématique générale', type: 'textarea', wide: true, rows: 2 },
  { name: 'notes', label: 'Notes (post-it)', type: 'textarea', wide: true, rows: 4 },
];

export async function renderPatient(view, id, tab = 'consultations') {
  const lieux = await api('listParam', 'lieux');
  const p = id ? await api('getPatient', id) : {};
  const etat = id ? await api('etatReglements', id) : null;
  if (id && !p) {
    location.hash = '#/patients';
    return;
  }
  if (!id) tab = 'fiche';

  const title = id ? `${p.nom || ''} ${p.prenom || ''}`.trim() : 'Nouveau patient';
  const sub = id
    ? [p.date_naissance ? `${frDate(p.date_naissance)} (${age(p.date_naissance)})` : null, p.mobile, p.email].filter(Boolean).join(' · ')
    : '';

  const tabs = [
    ['consultations', 'Consultations'],
    ['fiche', 'Fiche'],
    ['factures', 'Encaissements'],
    ['journal', 'Historique'],
  ];
  const content = h('div');

  put(view, 
    h('div', { class: 'toolbar' }, h('button', { class: 'link', onclick: () => (location.hash = '#/patients') }, '← Patients')),
    h('div', { class: 'title-row' }, h('h1', {}, title),
      etat ? (etat.aJour
        ? h('span', { class: 'status ok' }, 'Règlements à jour')
        : h('span', { class: 'status ko' }, `${etat.items.length} règlement(s) en attente : ${Object.entries(etat.totals).map(([d, v]) => money(v, d)).join(' + ')}`))
        : null),
    sub ? h('p', { class: 'muted', style: null }, sub) : null,
    p.notes ? h('div', { class: 'panel pre' }, p.notes) : null,
    id
      ? h('div', { class: 'tabs' }, tabs.map(([k, label]) =>
          h('button', { class: k === tab ? 'active' : '', onclick: () => (location.hash = `#/patients/${id}/${k}`) }, label)))
      : null,
    content,
  );

  if (tab === 'fiche') return renderFiche(content, p, lieux);
  if (tab === 'factures') return renderFactures(content, id);
  if (tab === 'journal') return renderJournal(content, id);
  return renderConsultationsPatient(content, p, lieux);
}

function renderFiche(content, p, lieux) {
  const f = form(PATIENT_FIELDS(lieux), p);
  const save = () => safe(async () => {
    const data = { ...f.read(), id: p.id };
    if (!data.nom) throw new Error('Le nom est obligatoire.');
    const newId = await api('savePatient', data);
    toast('Fiche enregistrée');
    if (p.id) refresh();
    else location.hash = `#/patients/${newId}/consultations`;
  });
  const del = () => safe(async () => {
    const l = await api('liensPatient', p.id);
    let msg = `Supprimer définitivement ce patient, ses ${l.consultations} consultation(s) et ses ${l.factures} encaissement(s) ?`;
    if (l.facturesValidees) msg += `\n\nAttention : ${l.facturesValidees} facture(s) numérotée(s) disparaîtront aussi de votre comptabilité.`;
    if (!confirm(msg)) return;
    await api('deletePatient', p.id);
    toast('Patient supprimé');
    location.hash = '#/patients';
  });
  put(content, 
    h('div', { class: 'panel' }, f.el),
    h('div', { class: 'toolbar' },
      h('button', { class: 'primary', onclick: save }, 'Enregistrer'),
      h('span', { class: 'spacer' }),
      p.id ? h('button', { class: 'danger', onclick: del }, 'Supprimer le patient') : null),
  );
}

async function renderConsultationsPatient(content, p, lieux) {
  const list = await api('listConsultations', { patientId: p.id, limit: 1000 });
  const cardsBox = h('div');
  const toolbar = h('div', { class: 'toolbar' });
  const openEditor = (consultId) => (location.hash = `#/seance/${p.id}/${consultId || 'new'}`);

  const cards = list.map((c) => {
    const body = h('div', { class: 'body hidden' });
    const header = h('header', {
      onclick: async () => {
        if (body.classList.contains('hidden') && !body.dataset.loaded) {
          const full = await api('getConsultation', c.id);
          put(body, ...[
            full.problematique ? [h('h4', {}, 'Problématique'), full.problematique] : null,
            full.compte_rendu ? [h('h4', {}, 'Compte rendu'), full.compte_rendu] : null,
            full.preconisations ? [h('h4', {}, 'Préconisations'), full.preconisations] : null,
            full.memo ? [h('h4', {}, 'Mémo'), full.memo] : null,
            h('div', { class: 'row-actions' }, h('button', { onclick: () => openEditor(c.id) }, 'Modifier')),
          ].flat().filter(Boolean));
          body.dataset.loaded = '1';
        }
        body.classList.toggle('hidden');
      },
    },
    h('span', { class: 'date' }, frDate(c.date)),
    c.methode ? h('span', { class: 'badge' }, c.methode) : null,
    h('span', {}, c.problematique || ''),
    h('span', { class: 'spacer', style: null }),
    h('span', { class: 'muted' }, [c.lieu, money(c.tarif, c.devise_code || 'EUR')].filter(Boolean).join(' · ')));
    return h('div', { class: 'consult-card' }, header, body);
  });

  put(toolbar,
    h('span', { class: 'muted' }, `${list.length} consultation(s)`),
    h('span', { class: 'spacer' }),
    h('button', { class: 'primary', onclick: () => openEditor(null) }, 'Nouvelle consultation'));
  put(cardsBox, cards);
  put(content, toolbar, cardsBox);
}

async function renderFactures(content, patientId) {
  const rows = await api('listFacturesPatient', patientId);
  const total = {};
  for (const r of rows) total[r.devise_code] = (total[r.devise_code] || 0) + (r.total_ttc || 0);
  put(content, 
    h('p', { class: 'muted' }, `${rows.length} encaissement(s). Total : `,
      Object.entries(total).map(([d, v]) => money(v, d)).join(' + ') || '0'),
    h('div', { class: 'table-wrap' },
      h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Date'), h('th', {}, 'N° facture'), h('th', {}, 'Prestation'), h('th', {}, 'Mode'),
          h('th', {}, 'Payé le'), h('th', { class: 'num' }, 'HT'), h('th', { class: 'num' }, 'TVA'), h('th', { class: 'num' }, 'TTC'), h('th', {}, ''))),
        h('tbody', {}, rows.map((r) => h('tr', { class: 'clickable', title: 'Ouvrir le PDF', onclick: () => safe(() => window.cab.factures.ouvrir(r.id)) },
          h('td', {}, frDate(r.date)), h('td', {}, r.numero || ''), h('td', {}, r.designation || ''),
          h('td', {}, r.modes || ''), h('td', {}, frDate(r.paye_le)),
          h('td', { class: 'num' }, money(r.total_ht, r.devise_code)),
          h('td', { class: 'num' }, r.total_taxe ? money(r.total_taxe, r.devise_code) : ''),
          h('td', { class: 'num' }, money(r.total_ttc, r.devise_code)),
          h('td', {}, h('button', { class: 'small danger', title: 'Supprimer cet encaissement', onclick: (e) => {
            e.stopPropagation();
            safe(async () => {
              let msg = `Supprimer l'encaissement du ${frDate(r.date)} (${money(r.total_ttc, r.devise_code)}) ?`;
              if (r.numero) msg += `\n\nAttention : la facture n° ${r.numero} disparaîtra aussi de votre comptabilité.`;
              if (!confirm(msg)) return;
              await api('deleteFacture', r.id);
              toast('Encaissement supprimé');
              refresh();
            });
          } }, 'Supprimer')))))),
    ),
    h('p', { class: 'muted' }, 'Cliquez sur une ligne pour ouvrir la facture en PDF.'),
  );
}

async function renderJournal(content, patientId) {
  const rows = await api('listJournalPatient', patientId);
  put(content, 
    rows.length
      ? h('div', { class: 'table-wrap' }, h('table', {},
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, frDate(r.date)), h('td', {}, r.intitule))))))
      : h('p', { class: 'muted' }, 'Aucun historique.'),
  );
}
