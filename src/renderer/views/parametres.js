import { h, api, safe, toast, form, money, refresh, put } from '../ui.js';

const TABS = [
  ['praticien', 'Praticien'],
  ['lieux', 'Lieux'],
  ['devises', 'Devises'],
  ['methodes', 'Méthodes'],
  ['modes_reglement', 'Modes de règlement'],
  ['protocoles', 'Protocoles'],
  ['securite', 'Mot de passe'],
];

export async function renderParametres(view, tab = 'praticien') {
  if (!TABS.some(([k]) => k === tab)) tab = 'praticien';
  const content = h('div');
  put(view, 
    h('h1', {}, 'Paramètres'),
    h('div', { class: 'tabs' }, TABS.map(([k, label]) =>
      h('button', { class: k === tab ? 'active' : '', onclick: () => (location.hash = `#/parametres/${k}`) }, label))),
    content,
  );
  if (tab === 'praticien') return renderPraticien(content);
  if (tab === 'securite') return renderSecurite(content);
  return renderTable(content, tab);
}

async function renderPraticien(content) {
  const p = await api('getPraticien');
  const f = form([
    { name: 'titre', label: 'Titre' },
    { name: 'nom', label: 'Nom' },
    { name: 'prenom', label: 'Prénom' },
    { name: 'nom_cabinet', label: 'Nom affiché (en-tête)' },
    { name: 'specialite', label: 'Spécialité / accroche', wide: true },
    { name: 'adresse1', label: 'Adresse' },
    { name: 'adresse2', label: 'Complément' },
    { name: 'cp', label: 'Code postal' },
    { name: 'ville', label: 'Ville' },
    { name: 'telephone', label: 'Téléphone' },
    { name: 'email', label: 'E-mail' },
    { name: 'site', label: 'Site web' },
    { name: 'siret', label: 'SIRET' },
    { name: 'tva_intra', label: 'N° TVA intracommunautaire' },
    { name: 'adeli', label: 'N° ADELI / RPPS' },
  ], p);

  const images = { logo: p.logo, signature: p.signature };
  const imageBox = (key, label) => {
    const box = h('div', { class: 'field' });
    const draw = () => box.replaceChildren(
      h('label', {}, label),
      images[key] ? h('img', { class: 'preview', src: `data:image/png;base64,${images[key]}`, alt: label }) : h('p', { class: 'muted' }, 'Aucune image'),
      h('button', { onclick: () => safe(async () => { const b = await window.cab.chooseImage(); if (b) { images[key] = b; draw(); } }) }, 'Choisir…'),
      images[key] ? h('button', { class: 'link', onclick: () => { images[key] = ''; draw(); } }, 'Retirer') : null,
    );
    draw();
    return box;
  };

  put(content, 
    h('div', { class: 'panel' }, f.el),
    h('div', { class: 'panel grid' }, imageBox('logo', 'Logo (en-tête des factures)'), imageBox('signature', 'Signature scannée')),
    h('button', {
      class: 'primary',
      onclick: () => safe(async () => {
        const data = { ...f.read() };
        for (const k of ['logo', 'signature']) data[k] = images[k] ? images[k] : null;
        await api('savePraticien', data);
        toast('Informations enregistrées');
      }),
    }, 'Enregistrer'),
  );
}

async function renderSecurite(content) {
  const oldP = h('input', { type: 'password' });
  const newP = h('input', { type: 'password' });
  const newP2 = h('input', { type: 'password' });
  put(content, 
    h('div', { class: 'panel', style: null },
      h('p', { class: 'muted' }, 'Le mot de passe chiffre vos données. Les sauvegardes faites avant le changement restent protégées par l\'ancien mot de passe.'),
      h('div', { class: 'grid' },
        h('div', { class: 'field' }, h('label', {}, 'Mot de passe actuel'), oldP),
        h('div', { class: 'field' }, h('label', {}, 'Nouveau mot de passe (8 caractères minimum)'), newP),
        h('div', { class: 'field' }, h('label', {}, 'Confirmez'), newP2)),
      h('div', { class: 'toolbar', style: null },
        h('button', {
          class: 'primary',
          onclick: () => safe(async () => {
            if (newP.value !== newP2.value) throw new Error('Les deux nouveaux mots de passe sont différents.');
            await window.cab.changePassword(oldP.value, newP.value);
            oldP.value = newP.value = newP2.value = '';
            toast('Mot de passe changé');
          }),
        }, 'Changer le mot de passe'))),
  );
}

// Description des tables de paramètres : colonnes affichées et champs du formulaire.
function tableSpec(table, ctx) {
  const actif = { name: 'actif', label: 'Actif', type: 'checkbox' };
  switch (table) {
    case 'lieux':
      return {
        title: 'Lieux de consultation',
        help: 'Chaque lieu peut avoir sa devise, son taux de TVA et son tarif par défaut.',
        cols: [['nom', 'Nom'], ['ville', 'Ville'], ['devise', 'Devise'], ['tarif', 'Tarif'], ['taux_tva', 'TVA %'], ['actif', 'Actif']],
        cell: (r, k) => (k === 'devise' ? ctx.deviseCode(r.devise_id) : k === 'tarif' ? money(r.tarif, ctx.deviseCode(r.devise_id) || 'EUR') : k === 'actif' ? (r.actif ? 'Oui' : 'Non') : r[k]),
        fields: [
          { name: 'nom', label: 'Nom *' }, { name: 'code', label: 'Code (repris de Consult)' },
          { name: 'adresse1', label: 'Adresse' }, { name: 'adresse2', label: 'Complément' },
          { name: 'cp', label: 'Code postal' }, { name: 'ville', label: 'Ville' }, { name: 'pays', label: 'Pays' },
          { name: 'devise_id', label: 'Devise par défaut', type: 'select', numeric: true, options: ctx.devises.map((d) => ({ value: d.id, label: d.code })) },
          { name: 'tarif', label: 'Tarif par défaut (TTC)', type: 'number', step: '0.01' },
          { name: 'taux_tva', label: 'Taux de TVA (%)', type: 'number', step: '0.1' },
          actif,
        ],
        defaults: { actif: 1 },
      };
    case 'devises':
      return {
        title: 'Devises',
        help: 'Ajoutez autant de devises que nécessaire. La devise par défaut est proposée quand le lieu n\'en précise pas.',
        cols: [['code', 'Code'], ['symbole', 'Symbole'], ['libelle', 'Libellé'], ['par_defaut', 'Par défaut'], ['actif', 'Active']],
        cell: (r, k) => (k === 'par_defaut' || k === 'actif' ? (r[k] ? 'Oui' : '') : r[k]),
        fields: [
          { name: 'code', label: 'Code ISO (ex. EUR, CHF) *' }, { name: 'symbole', label: 'Symbole *' },
          { name: 'libelle', label: 'Libellé' }, { name: 'decimales', label: 'Décimales', type: 'number' },
          { name: 'par_defaut', label: 'Devise par défaut', type: 'checkbox' }, { ...actif, label: 'Active' },
        ],
        defaults: { actif: 1, decimales: 2 },
      };
    case 'methodes':
      return {
        title: 'Méthodes',
        cols: [['libelle', 'Libellé'], ['actif', 'Active']],
        cell: (r, k) => (k === 'actif' ? (r.actif ? 'Oui' : 'Non') : r[k]),
        fields: [{ name: 'libelle', label: 'Libellé *', wide: true }, { ...actif, label: 'Active' }],
        defaults: { actif: 1 },
      };
    case 'modes_reglement':
      return {
        title: 'Modes de règlement',
        cols: [['libelle', 'Libellé'], ['actif', 'Actif']],
        cell: (r, k) => (k === 'actif' ? (r.actif ? 'Oui' : 'Non') : r[k]),
        fields: [{ name: 'libelle', label: 'Libellé *', wide: true }, actif],
        defaults: { actif: 1 },
      };
    case 'protocoles':
      return {
        title: 'Protocoles',
        cols: [['nom', 'Nom'], ['methode', 'Méthode']],
        cell: (r, k) => r[k],
        fields: [
          { name: 'nom', label: 'Nom *' }, { name: 'methode', label: 'Méthode' },
          { name: 'texte', label: 'Texte du protocole', type: 'textarea', wide: true, rows: 12 },
        ],
        defaults: {},
      };
    default:
      throw new Error('Onglet inconnu');
  }
}

async function renderTable(content, table) {
  const devises = await api('listParam', 'devises');
  const ctx = {
    devises,
    deviseCode: (id) => (devises.find((d) => d.id === id) || {}).code || '',
  };
  const spec = tableSpec(table, ctx);
  const rows = await api('listParam', table);
  const editor = h('div');

  const edit = (row) => {
    const f = form(spec.fields, row || spec.defaults);
    editor.replaceChildren(h('div', { class: 'panel' },
      h('h2', { style: null }, row ? 'Modifier' : 'Ajouter'),
      f.el,
      h('div', { class: 'toolbar', style: null },
        h('button', {
          class: 'primary',
          onclick: () => safe(async () => {
            const data = { ...f.read(), id: row && row.id };
            const required = spec.fields.filter((x) => x.label.endsWith('*')).map((x) => x.name);
            for (const k of required) if (data[k] == null) throw new Error('Champ obligatoire manquant.');
            await api('saveParam', table, data);
            toast('Enregistré');
            refresh();
          }),
        }, 'Enregistrer'),
        h('button', { onclick: () => editor.replaceChildren() }, 'Annuler'),
        h('span', { class: 'spacer' }),
        row ? h('button', {
          class: 'danger',
          onclick: () => safe(async () => {
            if (!confirm('Supprimer cet élément ?')) return;
            await api('deleteParam', table, row.id);
            toast('Supprimé');
            refresh();
          }),
        }, 'Supprimer') : null)));
    editor.scrollIntoView({ behavior: 'smooth' });
  };

  put(content, 
    spec.help ? h('p', { class: 'muted' }, spec.help) : null,
    h('div', { class: 'toolbar' }, h('span', { class: 'spacer' }), h('button', { class: 'primary', onclick: () => edit(null) }, 'Ajouter')),
    editor,
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, spec.cols.map(([, label]) => h('th', {}, label)))),
      h('tbody', {}, rows.map((r) => h('tr', { class: 'clickable', onclick: () => edit(r) },
        spec.cols.map(([k]) => h('td', {}, spec.cell(r, k) ?? ''))))))),
  );
}
