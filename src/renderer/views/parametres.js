import { h, api, safe, toast, form, money, refresh, put, jaugeFranchise } from '../ui.js';

const TABS = [
  ['praticien', 'Praticien'],
  ['lieux', 'Lieux'],
  ['modeles', 'Modèles de facture'],
  ['devises', 'Devises'],
  ['methodes', 'Méthodes'],
  ['modes_reglement', 'Modes de règlement'],
  ['protocoles', 'Protocoles'],
  ['impression', 'Impression des factures'],
  ['mail', 'Envoi des mails'],
  ['franchise', 'Franchise de TVA'],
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
  if (tab === 'franchise') return renderFranchise(content);
  if (tab === 'impression') return renderImpression(content);
  if (tab === 'mail') return renderMail(content);
  if (tab === 'modeles') return renderModeles(content);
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

async function renderImpression(content) {
  const conf = await window.cab.impression.conf();
  const nom = h('input', { type: 'text', value: conf.modele_nom });
  const apercu = h('code', {});
  const demander = h('input', { type: 'checkbox', checked: conf.demander });
  const prefixe = h('input', { type: 'text', value: conf.prefixe || '', maxlength: '10' });
  const prochain = h('strong', {}, conf.prochain);
  const majApercu = async () => {
    const ex = await window.cab.impression.apercu(nom.value);
    apercu.textContent = ex ? ex.replace(/\//g, ' \\ ') : '(aucune facture pour l\'exemple)';
  };
  nom.addEventListener('input', majApercu);
  const inserer = (k) => {
    const pos = nom.selectionStart ?? nom.value.length;
    nom.value = nom.value.slice(0, pos) + `{${k}}` + nom.value.slice(nom.selectionEnd ?? pos);
    nom.focus();
    majApercu();
  };
  const save = () => safe(async () => {
    await window.cab.impression.setConf({ modele_nom: nom.value, demander: demander.checked });
    toast('Réglages enregistrés');
  });
  put(content,
    h('div', { class: 'panel' },
      h('h2', {}, 'Dossier par défaut'),
      h('p', {}, conf.dossier ? h('strong', {}, conf.dossier) : h('span', { class: 'muted' }, 'Aucun dossier choisi : il sera demandé à la première impression.')),
      h('div', { class: 'toolbar' },
        h('button', { onclick: () => safe(async () => { if (await window.cab.impression.chooseDossier()) refresh(); }) }, 'Choisir le dossier…'),
        conf.dossier ? h('button', { onclick: () => window.cab.factures.openFolder(conf.dossier) }, 'Ouvrir le dossier') : null),
      h('label', { class: 'check' }, demander, ' Demander le dossier à chaque impression (le dossier ci-dessus est alors proposé)'),
      h('h2', {}, 'Nom des fichiers'),
      h('p', { class: 'muted' }, 'Composez le nom avec les éléments ci-dessous (cliquez pour les insérer). Un « / » crée un sous-dossier, par exemple {annee}/{mois} - {nom_mois}/{numero}-({patient}).'),
      h('div', { class: 'field wide' }, nom),
      h('div', { class: 'suggestions' }, Object.entries(conf.etiquettes).map(([k, aide]) =>
        h('button', { type: 'button', class: 'small', title: aide, onclick: () => inserer(k) }, `{${k}}`))),
      h('p', {}, 'Exemple : ', apercu),
      h('div', { class: 'toolbar' },
        h('button', { class: 'primary', onclick: save }, 'Enregistrer'),
        h('button', { onclick: () => { nom.value = conf.defaut; majApercu(); } }, 'Nom par défaut (comme Consult)'))),
    h('div', { class: 'panel' },
      h('h2', {}, 'Numérotation'),
      h('p', { class: 'muted' }, "Si vous facturez tous les deux pour la même société depuis deux ordinateurs, donnez un préfixe différent à chaque poste (par exemple « A- ») pour que deux factures ne portent jamais le même numéro. Le compteur continue à la suite. Laissez vide pour ne rien changer."),
      h('div', { class: 'grid' }, h('div', { class: 'field' }, h('label', {}, 'Préfixe des numéros'), prefixe)),
      h('p', {}, 'Prochain numéro : ', prochain),
      h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => safe(async () => {
        prochain.textContent = await window.cab.impression.setPrefixe(prefixe.value);
        toast('Préfixe enregistré');
      }) }, 'Enregistrer le préfixe'))),
  );
  majApercu();
}

async function renderMail(content) {
  const conf = await window.cab.mail.conf();
  const f = form([
    { section: 'Expéditeur' },
    { name: 'expediteur', label: "Adresse d'expédition (ex. contact@votre-domaine.fr)", type: 'email' },
    { name: 'nom_expediteur', label: "Nom affiché (ex. Cabinet de thérapie)" },
    { name: 'copie', label: "M'envoyer une copie cachée de chaque mail", type: 'checkbox' },
    { section: "Serveur d'envoi (SMTP)" },
    { name: 'serveur', label: 'Serveur (Gmail : smtp.gmail.com)' },
    { name: 'port', label: 'Port (Gmail : 465)', type: 'number', step: '1' },
    { name: 'securise', label: 'Connexion sécurisée SSL/TLS (port 465)', type: 'checkbox' },
    { name: 'identifiant', label: 'Identifiant (votre adresse de connexion)' },
    { name: 'mot_de_passe', label: "Mot de passe d'application", type: 'password' },
    { section: 'Mail proposé' },
    { name: 'objet', label: 'Objet', wide: true },
    { name: 'message', label: 'Message ({numero}, {date}, {montant}, {prenom}, {nom}, {signature})', type: 'textarea', wide: true, rows: 7 },
  ], conf);
  const PRESETS = {
    gmail: ['smtp.gmail.com', 465, true],
    ovh: ['ssl0.ovh.net', 465, true],
    ovhpro: ['pro1.mail.ovh.net', 587, false],
  };
  const preset = h('select', {},
    h('option', { value: '' }, 'Choisir un préréglage…'),
    h('option', { value: 'ovh' }, 'OVH MX Plan (ssl0.ovh.net)'),
    h('option', { value: 'ovhpro' }, 'OVH Email Pro (pro1.mail.ovh.net)'),
    h('option', { value: 'gmail' }, 'Gmail (smtp.gmail.com)'));
  preset.addEventListener('change', () => {
    const p = PRESETS[preset.value];
    if (!p) return;
    f.inputs.serveur.input.value = p[0];
    f.inputs.port.input.value = p[1];
    f.inputs.securise.input.checked = p[2];
  });
  const save = async () => {
    await window.cab.mail.setConf(f.read());
    toast('Réglages enregistrés');
  };
  put(content,
    h('div', { class: 'panel' },
      h('div', { class: 'toolbar' }, h('span', {}, 'Messagerie :'), preset),
      h('p', { class: 'muted' }, "Avec une adresse OVH, l'identifiant est l'adresse complète et le mot de passe celui de l'adresse. Avec Gmail, créez un « mot de passe d'application » (Compte Google > Sécurité > Validation en deux étapes > Mots de passe des applications) et collez-le ici. Pour envoyer depuis une autre adresse que celle du compte Gmail, ajoutez-la d'abord dans Gmail > Paramètres > Comptes > « Envoyer des e-mails en tant que ». Le mot de passe reste dans votre base chiffrée, sur ce poste uniquement."),
      f.el,
      h('div', { class: 'toolbar' },
        h('button', { class: 'primary', onclick: () => safe(save) }, 'Enregistrer'),
        h('button', { onclick: () => safe(async () => { await save(); await window.cab.mail.tester(); toast("Mail de test envoyé à l'adresse d'expédition"); }) }, "Enregistrer et m'envoyer un mail de test"))),
  );
}

async function renderFranchise(content) {
  const conf = await api('getFranchise');
  const f = form([
    { name: 'active', label: 'Je suis en franchise de TVA (micro-entreprise) : afficher la jauge du plafond', type: 'checkbox', wide: true },
    { name: 'seuil', label: 'Seuil de base de la franchise (€)', type: 'number', step: '1' },
    { name: 'seuil_majore', label: 'Seuil majoré (€)', type: 'number', step: '1' },
    { name: 'plafond_micro', label: "Plafond de chiffre d'affaires de la micro-entreprise (€)", type: 'number', step: '1' },
  ], conf);
  const save = () => safe(async () => {
    await api('saveFranchise', f.read());
    toast('Réglages enregistrés');
    refresh();
  });
  put(content,
    h('div', { class: 'panel' },
      h('p', { class: 'muted' }, "Montants 2026-2028 pour les prestations de services : 37 500 € (base), 41 250 € (majoré), 83 600 € (plafond micro). Ils peuvent changer avec une loi de finances : vérifiez-les chaque année. Le chiffre d'affaires compté est celui encaissé dans l'année, en euros, pour les lieux cochés « compte pour la micro-entreprise » dans l'onglet Lieux."),
      f.el,
      h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: save }, 'Enregistrer'))),
    (await api('getFranchise')).active ? jaugeFranchise(await api('etatFranchise')) : null,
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
 cols: [['nom', 'Nom'], ['ville', 'Ville'], ['devise', 'Devise'], ['tarif', 'Tarif'], ['taux_tva', 'TVA %'], ['modele', 'Modèle de facture'], ['actif', 'Actif']],
        cell: (r, k) => (k === 'modele' ? ((ctx.modeles.find((m) => m.id === r.modele_id) || ctx.modeles.find((m) => m.par_defaut) || {}).nom || '') : k === 'devise' ? ctx.deviseCode(r.devise_id) : k === 'tarif' ? money(r.tarif, ctx.deviseCode(r.devise_id) || 'EUR') : k === 'actif' ? (r.actif ? 'Oui' : 'Non') : r[k]),
        fields: [
          { name: 'nom', label: 'Nom *' }, { name: 'code', label: 'Code (repris de Consult)' },
          { name: 'adresse1', label: 'Adresse' }, { name: 'adresse2', label: 'Complément' },
          { name: 'cp', label: 'Code postal' }, { name: 'ville', label: 'Ville' }, { name: 'pays', label: 'Pays' },
          { name: 'devise_id', label: 'Devise par défaut', type: 'select', numeric: true, options: ctx.devises.map((d) => ({ value: d.id, label: d.code })) },
          { name: 'tarif', label: 'Tarif par défaut (TTC)', type: 'number', step: '0.01' },
          { name: 'taux_tva', label: 'Taux de TVA (%)', type: 'number', step: '0.1' },
          { name: 'modele_id', label: 'Modèle de facture', type: 'select', numeric: true, options: ctx.modeles.map((m) => ({ value: m.id, label: m.nom + (m.par_defaut ? ' (par défaut)' : '') })) },
          { name: 'compte_micro', label: "Compte dans le chiffre d'affaires de la micro-entreprise (décochez pour un lieu facturé par une société)", type: 'checkbox', wide: true },
          actif,
        ],
        defaults: { actif: 1, compte_micro: 1 },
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
  const modeles = table === 'lieux' ? await api('listModeles') : [];
  const ctx = {
    devises,
    modeles,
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

// ---------- Modèles de facture ----------

const MODELE_FIELDS = [
  { section: 'Modèle' },
  { name: 'nom', label: 'Nom du modèle *' },
  { name: 'titre', label: 'Titre du document' },
  { name: 'par_defaut', label: 'Modèle par défaut', type: 'checkbox' },
  { section: 'En-tête (émetteur de la facture)' },
  { name: 'emetteur_nom', label: 'Nom affiché (praticien ou société)' },
  { name: 'emetteur_sous_titre', label: 'Sous-titre (spécialité, forme juridique…)', wide: true },
  { name: 'adresse1', label: 'Adresse' },
  { name: 'adresse2', label: 'Complément' },
  { name: 'cp', label: 'Code postal' },
  { name: 'ville', label: 'Ville' },
  { name: 'telephone', label: 'Téléphone' },
  { name: 'email', label: 'E-mail' },
  { name: 'site', label: 'Site web' },
  { name: 'lignes_entete', label: "Lignes supplémentaires d'en-tête (une par ligne)", type: 'textarea', wide: true, rows: 2 },
  { section: 'Mentions légales' },
  { name: 'siret', label: 'SIRET' },
  { name: 'tva_intra', label: 'N° TVA intracommunautaire' },
  { name: 'ligne_bas', label: 'Ligne de bas de page (vide = N° TVA et SIRET)', wide: true },
  { name: 'mention_tva', label: 'Mention si pas de TVA (ex. TVA non applicable, art. L. 233-3 du CIBS : adaptée seule à la date de la facture)', wide: true },
  { name: 'mentions_pied', label: 'Mentions en pied de page', type: 'textarea', wide: true, rows: 3 },
  { section: 'Signature et affichage' },
  { name: 'ville_signature', label: 'Fait à (ville)' },
  { name: 'signataire', label: 'Nom du signataire' },
  { name: 'afficher_concerne', label: 'Afficher « Concerne » (patient)', type: 'checkbox' },
  { name: 'afficher_reglement', label: 'Afficher la date et le mode de règlement', type: 'checkbox' },
  { name: 'afficher_signature', label: 'Afficher la signature scannée', type: 'checkbox' },
  { name: 'afficher_tva_recuperable', label: 'Afficher « Dont TVA récupérable »', type: 'checkbox' },
];

async function renderModeles(content) {
  const modeles = await api('listModeles');
  const editor = h('div');

  const edit = (m) => {
    const values = m || { titre: 'FACTURE', afficher_concerne: 1, afficher_reglement: 1, afficher_signature: 1, afficher_tva_recuperable: 1 };
    const f = form(MODELE_FIELDS, values);
    const images = { logo: values.logo || null, signature: values.signature || null };
    const imageBox = (key, label) => {
      const box = h('div', { class: 'field' });
      const draw = () => box.replaceChildren(
        h('label', {}, label),
        images[key] ? h('img', { class: 'preview', src: `data:image/png;base64,${images[key]}`, alt: label }) : h('p', { class: 'muted' }, 'Aucune image'),
        h('button', { onclick: () => safe(async () => { const b = await window.cab.chooseImage(); if (b) { images[key] = b; draw(); } }) }, 'Choisir…'),
        images[key] ? h('button', { class: 'link', onclick: () => { images[key] = null; draw(); } }, 'Retirer') : null);
      draw();
      return box;
    };
    editor.replaceChildren(h('div', { class: 'panel' },
      f.el,
      h('div', { class: 'grid', style: null }, imageBox('logo', 'Logo'), imageBox('signature', 'Signature scannée')),
      h('div', { class: 'toolbar' },
        h('button', {
          class: 'primary',
          onclick: () => safe(async () => {
            const data = { ...f.read(), id: m && m.id, logo: images.logo || null, signature: images.signature || null };
            if (!data.nom) throw new Error('Le nom du modèle est obligatoire.');
            await api('saveModele', data);
            toast('Modèle enregistré');
            refresh();
          }),
        }, 'Enregistrer'),
        h('button', { onclick: () => editor.replaceChildren() }, 'Annuler'),
        h('span', { class: 'spacer' }),
        m && !m.par_defaut ? h('button', {
          class: 'danger',
          onclick: () => safe(async () => {
            if (!confirm('Supprimer ce modèle ? Les lieux qui l\'utilisent repasseront sur le modèle par défaut.')) return;
            await api('deleteModele', m.id);
            refresh();
          }),
        }, 'Supprimer') : null)));
    editor.scrollIntoView({ behavior: 'smooth' });
  };

  put(content,
    h('p', { class: 'muted' }, 'Un modèle définit tout ce qui apparaît sur la facture. Créez par exemple un modèle pour votre société et choisissez-le dans Paramètres > Lieux pour le cabinet concerné.'),
    h('div', { class: 'toolbar' }, h('span', { class: 'spacer' }), h('button', { class: 'primary', onclick: () => edit(null) }, 'Nouveau modèle')),
    editor,
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Modèle'), h('th', {}, 'Émetteur'), h('th', {}, 'SIRET'), h('th', {}, 'Par défaut'))),
      h('tbody', {}, modeles.map((m) => h('tr', { class: 'clickable', onclick: () => edit(m) },
        h('td', {}, m.nom), h('td', {}, m.emetteur_nom || ''), h('td', {}, m.siret || ''), h('td', {}, m.par_defaut ? 'Oui' : ''))))))
  );
}
