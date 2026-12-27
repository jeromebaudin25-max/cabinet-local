'use strict';
// Factures : modèles paramétrables, numérotation, validation et mise en page (HTML pour le PDF).
const { get } = require('./db');
const { dateCourte, dateLongue, nomMois, montant } = require('./format');

const MODELE_COLS = [
  'nom', 'titre', 'emetteur_nom', 'emetteur_sous_titre', 'adresse1', 'adresse2', 'cp', 'ville', 'telephone',
  'email', 'site', 'siret', 'tva_intra', 'lignes_entete', 'mention_tva', 'mentions_pied', 'ligne_bas',
  'ville_signature', 'signataire', 'afficher_concerne', 'afficher_reglement', 'afficher_signature',
  'afficher_tva_recuperable', 'logo', 'signature', 'par_defaut',
];

const PIED_DEFAUT =
  "Conformément à l'article L441-10 du Code de commerce, une indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement est fixée à 40 €.\n" +
  'Tout retard de paiement sera pénalisé au taux légal majoré de 7 points. Seule la TVA sur le prix effectivement payé ouvre droit à déduction.';

// ---------- Modèles ----------

/** Crée le modèle par défaut à partir de la fiche praticien s'il n'existe aucun modèle. */
function ensureModeleDefaut() {
  const db = get();
  const existing = db.prepare('SELECT id FROM modeles_facture ORDER BY par_defaut DESC, id LIMIT 1').get();
  if (existing) return existing.id;
  const p = db.prepare('SELECT * FROM praticien WHERE id = 1').get() || {};
  const nom = p.nom_cabinet || [p.prenom, p.nom].filter(Boolean).join(' ');
  return db.prepare(
    `INSERT INTO modeles_facture (nom, emetteur_nom, emetteur_sous_titre, adresse1, adresse2, cp, ville, telephone, email, site,
       siret, tva_intra, mentions_pied, ville_signature, signataire, logo, signature, par_defaut)
     VALUES (@nom, @emetteur_nom, @sous, @adresse1, @adresse2, @cp, @ville, @telephone, @email, @site,
       @siret, @tva_intra, @pied, @ville_sig, @signataire, @logo, @signature, 1)`
  ).run({
    nom: 'Modèle principal', emetteur_nom: nom || null, sous: p.specialite || null,
    adresse1: p.adresse1 || null, adresse2: p.adresse2 || null, cp: p.cp || null, ville: p.ville || null,
    telephone: p.telephone || null, email: p.email || null, site: p.site || null,
    siret: p.siret || null, tva_intra: p.tva_intra || null, pied: PIED_DEFAUT, ville_sig: p.ville || null,
    signataire: [p.nom, p.prenom].filter(Boolean).join(' ') || null, logo: p.logo || null, signature: p.signature || null,
  }).lastInsertRowid;
}

function b64(row) {
  if (!row) return row;
  return {
    ...row,
    logo: row.logo ? Buffer.from(row.logo).toString('base64') : null,
    signature: row.signature ? Buffer.from(row.signature).toString('base64') : null,
  };
}

function listModeles() {
  ensureModeleDefaut();
  return get().prepare('SELECT * FROM modeles_facture ORDER BY par_defaut DESC, nom').all().map(b64);
}

function saveModele(data) {
  const db = get();
  const row = {};
  for (const c of MODELE_COLS) {
    if (!Object.prototype.hasOwnProperty.call(data, c)) continue;
    let v = data[c];
    if (v === '') v = null;
    if (typeof v === 'boolean') v = v ? 1 : 0;
    if ((c === 'logo' || c === 'signature') && typeof v === 'string') v = Buffer.from(v, 'base64');
    row[c] = v;
  }
  return db.transaction(() => {
    let id = data.id;
    const cols = Object.keys(row);
    if (id) {
      if (cols.length) db.prepare(`UPDATE modeles_facture SET ${cols.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @__id`).run({ ...row, __id: id });
    } else {
      if (!row.nom) row.nom = 'Nouveau modèle';
      const k = Object.keys(row);
      id = db.prepare(`INSERT INTO modeles_facture (${k.join(', ')}) VALUES (${k.map((x) => '@' + x).join(', ')})`).run(row).lastInsertRowid;
    }
    if (row.par_defaut) db.prepare('UPDATE modeles_facture SET par_defaut = 0 WHERE id <> ?').run(id);
    return id;
  })();
}

function deleteModele(id) {
  const db = get();
  const m = db.prepare('SELECT par_defaut FROM modeles_facture WHERE id = ?').get(id);
  if (m && m.par_defaut) throw new Error('Le modèle par défaut ne peut pas être supprimé.');
  db.transaction(() => {
    db.prepare('UPDATE lieux SET modele_id = NULL WHERE modele_id = ?').run(id);
    db.prepare('DELETE FROM modeles_facture WHERE id = ?').run(id);
  })();
}

function modelePourLieu(lieuId) {
  const db = get();
  const defId = ensureModeleDefaut();
  const l = lieuId ? db.prepare('SELECT modele_id FROM lieux WHERE id = ?').get(lieuId) : null;
  const id = (l && l.modele_id) || defId;
  return db.prepare('SELECT * FROM modeles_facture WHERE id = ?').get(id) || db.prepare('SELECT * FROM modeles_facture WHERE id = ?').get(defId);
}

// ---------- Liste et détail ----------

function listFactures({ from = null, to = null, lieuId = null, statut = null, q = '' } = {}) {
  const term = String(q || '').trim();
  return get()
    .prepare(
      `SELECT f.id, f.numero, f.date, f.statut, f.devise_code, f.total_ht, f.total_taxe, f.total_ttc,
              f.destinataire_nom, l.nom AS lieu, l.code AS lieu_code, p.nom, p.prenom,
              (SELECT ifnull(sum(montant), 0) FROM paiements WHERE facture_id = f.id) AS paye,
              (SELECT group_concat(ifnull(mode, ''), ', ') FROM paiements WHERE facture_id = f.id) AS modes
         FROM factures f
         LEFT JOIN lieux l ON l.id = f.lieu_id
         LEFT JOIN patients p ON p.id = f.patient_id
        WHERE (@from IS NULL OR f.date >= @from) AND (@to IS NULL OR f.date <= @to)
          AND (@lieuId IS NULL OR f.lieu_id = @lieuId)
          AND (@statut IS NULL OR f.statut = @statut)
          AND (@term = '' OR f.numero LIKE @like OR p.nom LIKE @like OR p.prenom LIKE @like OR f.destinataire_nom LIKE @like)
        ORDER BY f.date, f.numero, f.id`
    )
    .all({ from, to, lieuId, statut, term, like: `%${term}%` });
}

function getFactureComplete(id) {
  const db = get();
  const f = db.prepare('SELECT * FROM factures WHERE id = ?').get(id);
  if (!f) throw new Error('Facture introuvable');
  f.lignes = db.prepare('SELECT * FROM facture_lignes WHERE facture_id = ? ORDER BY ordre, id').all(id);
  f.paiements = db.prepare('SELECT * FROM paiements WHERE facture_id = ? ORDER BY date, id').all(id);
  f.patient = f.patient_id ? db.prepare('SELECT nom, prenom FROM patients WHERE id = ?').get(f.patient_id) : null;
  f.lieu = f.lieu_id ? db.prepare('SELECT code, nom FROM lieux WHERE id = ?').get(f.lieu_id) : null;
  return f;
}

// ---------- Numérotation ----------

/** Numéro suivant : date AAAAMMJJ, une barre, puis le compteur (même format que Consult). */
function prochainNumero(dateIso) {
  const db = get();
  const max = db.prepare(
    "SELECT max(CAST(substr(numero, instr(numero, '/') + 1) AS INTEGER)) AS m FROM factures WHERE numero LIKE '%/%'"
  ).get().m || 0;
  const r = db.prepare("SELECT valeur FROM reglages WHERE cle = 'compteur_facture'").get();
  const compteur = Math.max(max, r ? Number(JSON.parse(r.valeur)) || 0 : 0) + 1;
  // Préfixe facultatif (ex. « A- ») pour distinguer les numéros de deux postes qui facturent pour la même société.
  const pr = db.prepare("SELECT valeur FROM reglages WHERE cle = 'prefixe_numero'").get();
  const prefixe = pr ? String(JSON.parse(pr.valeur) || '').replace(/[\/\\]/g, '') : '';
  return `${prefixe}${String(dateIso).replace(/-/g, '').slice(0, 8)}/${compteur}`;
}

/** Valide des brouillons : numérotation dans l'ordre des dates. Une facture validée n'est plus modifiable. */
function validerFactures(ids) {
  const db = get();
  const list = db
    .prepare(`SELECT id, date FROM factures WHERE statut = 'brouillon' AND id IN (${ids.map(() => '?').join(',') || 'NULL'}) ORDER BY date, id`)
    .all(...ids);
  db.transaction(() => {
    for (const f of list) {
      const numero = prochainNumero(f.date);
      db.prepare("UPDATE factures SET statut = 'validee', numero = ? WHERE id = ?").run(numero, f.id);
      db.prepare("INSERT INTO reglages (cle, valeur) VALUES ('compteur_facture', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur")
        .run(JSON.stringify(Number(numero.split('/')[1])));
    }
  })();
  return list.length;
}

// ---------- Mise en page ----------

/**
 * Mention de franchise de TVA selon la date de la facture : à partir du
 * 1er janvier 2027, l'art. 293 B du CGI devient l'art. L. 233-3 du CIBS
 * (recodification). Les factures antérieures gardent l'ancienne mention.
 */
function mentionTva(texte, date) {
  if (!texte) return texte;
  const cgi = /art(icle)?\.?\s*293\s*B\s*(du\s*)?(CGI|code général des impôts)/i;
  const cibs = /art(icle)?\.?\s*L\.?\s*233-3\s*(du\s*)?CIBS/i;
  if (String(date) >= '2027-01-01') return texte.replace(cgi, 'art. L. 233-3 du CIBS');
  return texte.replace(cibs, 'art. 293 B du CGI');
}


const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');
const img = (buf) => (buf ? `data:image/png;base64,${Buffer.from(buf).toString('base64')}` : null);

function factureHtml(f, m) {
  const devise = f.devise_code || 'EUR';
  const taux = [...new Set(f.lignes.map((l) => Number(l.taux_taxe) || 0))];
  const contact = [m.telephone ? `Tél : ${m.telephone}` : null, m.email, m.site].filter(Boolean).join(' - ');
  const paiement = f.paiements[0];
  const ligneBas = m.ligne_bas || [m.tva_intra ? `N° TVA Intracommunautaire : ${m.tva_intra}` : null, m.siret ? `Siret : ${m.siret}` : null].filter(Boolean).join(' - ');
  const concerne = f.patient ? [f.patient.nom, f.patient.prenom].filter(Boolean).join(' ') : '';
  const signature = img(m.signature);
  const logo = img(m.logo);

  const lignes = f.lignes.map((l) => `
      <tr><td class="designation">${nl(l.designation)}</td><td class="num">${esc(montant(l.prix_ht * (l.quantite || 1), devise))}</td></tr>`).join('');

  const taxeLabel = taux.length === 1 && taux[0] > 0 ? `TAXE ou TVA au taux de ${String(taux[0]).replace('.', ',')} % :` : 'TVA :';

  return `
  <section class="facture">
    <header>
      ${logo ? `<img class="logo" src="${logo}" alt="">` : '<div class="logo"></div>'}
      <div class="emetteur">
        <div class="nom">${esc(m.emetteur_nom)}</div>
        ${m.emetteur_sous_titre ? `<div class="sous-titre">${esc(m.emetteur_sous_titre)}</div>` : ''}
        <div class="adresse">${esc(m.adresse1)}${m.adresse2 ? '<br>' + esc(m.adresse2) : ''}<br>${esc([m.cp, m.ville].filter(Boolean).join(' - '))}</div>
        ${contact ? `<div class="contact">${esc(contact)}</div>` : ''}
        ${m.lignes_entete ? `<div class="contact">${nl(m.lignes_entete)}</div>` : ''}
      </div>
    </header>

    <div class="destinataire">
      <strong>${esc(f.destinataire_nom)}</strong><br>
      ${esc(f.destinataire_adresse1)}${f.destinataire_adresse2 ? '<br>' + esc(f.destinataire_adresse2) : ''}<br><br>
      ${esc([f.destinataire_cp, f.destinataire_ville].filter(Boolean).join('   '))}
    </div>

    <div class="titre">${esc(f.statut === 'avoir' ? 'AVOIR' : m.titre || 'FACTURE')}</div>
    <div class="numero">${esc(f.numero || 'BROUILLON (non numérotée)')}</div>

    <div class="meta">
      <div class="date-box">Facture du ${esc(dateCourte(f.date))}</div>
      ${m.afficher_concerne && concerne ? `<div class="concerne">Concerne ${esc(concerne)}</div>` : ''}
    </div>

    <table class="detail">
      <thead><tr><th>Détail de la facture</th><th class="num">Montant HT</th></tr></thead>
      <tbody>${lignes}<tr class="filler"><td></td><td></td></tr></tbody>
    </table>
    <table class="totaux">
      ${f.total_taxe ? `<tr><td class="label">${esc(taxeLabel)}</td><td class="num">${esc(montant(f.total_taxe, devise))}</td></tr>` : ''}
      <tr class="ttc"><td class="label">${f.total_taxe ? 'TOTAL TTC' : 'TOTAL'}</td><td class="num">${esc(montant(f.total_ttc, devise))}</td></tr>
    </table>
    ${f.total_taxe && m.afficher_tva_recuperable ? `<div class="recup">*Dont TVA récupérable : ${esc(Number(f.total_taxe).toFixed(2))}</div>` : ''}
    ${!f.total_taxe && m.mention_tva ? `<div class="recup">${esc(mentionTva(m.mention_tva, f.date))}</div>` : ''}

    ${m.afficher_reglement && paiement ? `
    <div class="reglement">
      Facture réglée en date du ${esc(dateLongue(paiement.date))}<br>
      Mode de règlement : ${esc(paiement.mode || '')}.
    </div>` : ''}

    <div class="signature">
      ${m.ville_signature ? `<div>Fait à ${esc(m.ville_signature.toUpperCase())}, le ${esc(dateCourte(f.date))}</div>` : ''}
      ${m.signataire ? `<div class="signataire">${esc(m.signataire)}</div>` : ''}
      ${m.afficher_signature && signature ? `<img src="${signature}" alt="">` : ''}
    </div>

    <footer>
      ${m.mentions_pied ? `<div class="mentions">${nl(m.mentions_pied)}</div>` : ''}
      ${ligneBas ? `<div class="bas">${esc(ligneBas)}</div>` : ''}
    </footer>
  </section>`;
}

const CSS = `
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #000; }
  .facture { width: 210mm; height: 297mm; padding: 14mm 14mm 12mm; position: relative; page-break-after: always; overflow: hidden; }
  .facture:last-child { page-break-after: auto; }
  header { display: flex; gap: 8mm; align-items: flex-start; }
  .logo { width: 32mm; max-height: 30mm; object-fit: contain; }
  .emetteur { flex: 1; border-bottom: 0.4mm solid #000; padding-bottom: 2mm; }
  .emetteur .nom { font-size: 20pt; font-weight: bold; }
  .emetteur .sous-titre { font-style: italic; margin: 1mm 0 1.5mm; }
  .emetteur .contact { font-size: 8.5pt; margin-top: 1mm; }
  .destinataire { margin: 10mm 0 0 auto; width: 88mm; border: 0.3mm solid #000; border-radius: 3mm; padding: 5mm 6mm; min-height: 32mm; }
  .titre { margin: 8mm auto 0; width: 85mm; text-align: center; font-size: 20pt; font-weight: bold; border: 0.2mm solid #999; border-radius: 2mm; padding: 2mm; }
  .numero { text-align: center; font-size: 13pt; margin: 2mm 0 6mm; }
  .meta { display: flex; align-items: center; gap: 30mm; margin-bottom: 1mm; }
  .date-box { border: 0.3mm solid #000; padding: 1.5mm 3mm; }
  table { width: 100%; border-collapse: collapse; }
  .detail th, .detail td { border: 0.3mm solid #000; padding: 1.5mm 2mm; text-align: left; font-weight: normal; }
  .detail td { border-top: none; border-bottom: none; }
  .detail tr:last-child td { border-bottom: 0.3mm solid #000; }
  .detail .designation { font-weight: bold; }
  .detail th.num, .detail td.num { width: 34mm; text-align: right; }
  .detail .filler td { height: 22mm; }
  .totaux td { border: 0.3mm solid #000; border-top: none; padding: 2mm; }
  .totaux .label { text-align: right; }
  .totaux .num { width: 34mm; text-align: right; }
  .totaux tr.ttc .label { width: auto; }
  .recup { text-align: right; font-size: 8pt; font-weight: bold; margin-top: 2mm; }
  .reglement { margin-top: 8mm; }
  .signature { margin: 8mm 0 0 auto; width: 80mm; text-align: right; }
  .signature .signataire { margin-top: 3mm; }
  .signature img { max-width: 60mm; max-height: 28mm; margin-top: 2mm; }
  footer { position: absolute; left: 14mm; right: 14mm; bottom: 10mm; font-size: 7pt; }
  footer .mentions { margin-bottom: 14mm; }
  footer .bas { border-top: 0.3mm solid #000; padding-top: 1.5mm; text-align: center; font-size: 8.5pt; }
`;

/** Document HTML (une page A4 par facture), prêt à imprimer en PDF. */
function documentHtml(ids) {
  const sections = ids.map((id) => {
    const f = getFactureComplete(id);
    return factureHtml(f, modelePourLieu(f.lieu_id));
  });
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><style>${CSS}</style></head><body>${sections.join('')}</body></html>`;
}

// ---------- Rangement des PDF ----------

// Nom par défaut, comme dans Consult : 20261218_8403-[C]-(NOM Prénom)
const MODELE_NOM_DEFAUT = '{numero}-[{cabinet}]-({patient})';

const ETIQUETTES = {
  numero: 'numéro de facture (20261218_8403)',
  annee: 'année (2026)',
  mois: 'mois en chiffres (12)',
  nom_mois: 'mois en lettres (Décembre)',
  jour: 'jour (18)',
  date: 'date (20261218)',
  cabinet: 'code du cabinet (C)',
  cabinet_nom: 'nom du cabinet',
  nom: 'nom du patient',
  prenom: 'prénom du patient',
  patient: 'NOM Prénom',
  montant: 'montant TTC (65,00)',
};

const propre = (s) => String(s).replace(/[<>:"\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Chemin relatif du PDF d'une facture selon un modèle de nom. Un « / » ou un
 * « \\ » crée des sous-dossiers, par exemple « {annee}/{mois} - {nom_mois}/{numero} ».
 */
function cheminFacture(id, modele) {
  const f = getFactureComplete(id);
  const [a, m, j] = String(f.date).split('-');
  const v = {
    numero: (f.numero || `brouillon-${f.id}`).replace(/\//g, '_'),
    annee: a, mois: m, nom_mois: nomMois(Number(m)), jour: j, date: `${a}${m}${j}`,
    cabinet: (f.lieu && f.lieu.code) || '', cabinet_nom: (f.lieu && f.lieu.nom) || '',
    nom: (f.patient && f.patient.nom) || '', prenom: (f.patient && f.patient.prenom) || '',
    patient: f.patient ? [f.patient.nom, f.patient.prenom].filter(Boolean).join(' ') : '',
    montant: montant(f.total_ttc).replace(/\s*[^\d,.-]+$/, ''),
  };
  const segments = String(modele || MODELE_NOM_DEFAUT)
    .split(/[\\/]+/)
    .map((seg) => propre(seg.replace(/\{(\w+)\}/g, (x, k) => (k in v ? v[k] : x)).replace(/\[\s*\]|\(\s*\)/g, '').replace(/-{2,}/g, '-').replace(/^[-_ ]+|[-_ .]+$/g, '')))
    .filter((seg) => seg && seg !== '.' && seg !== '..');
  if (!segments.length) segments.push(v.numero);
  return segments.join('/') + '.pdf';
}

/** Une facture récente, pour montrer un exemple de nom. */
function exempleId() {
  const r = get().prepare('SELECT id FROM factures ORDER BY numero IS NULL, date DESC, id DESC LIMIT 1').get();
  return r ? r.id : null;
}

/** Nom de fichier simple (sans sous-dossier), pour un PDF temporaire. */
function nomFichier(id) {
  return cheminFacture(id, MODELE_NOM_DEFAUT);
}

module.exports = {
  ensureModeleDefaut, listModeles, saveModele, deleteModele, modelePourLieu,
  mentionTva, listFactures, getFactureComplete, prochainNumero, validerFactures, documentHtml, nomFichier, cheminFacture, exempleId, ETIQUETTES, MODELE_NOM_DEFAUT,
};
