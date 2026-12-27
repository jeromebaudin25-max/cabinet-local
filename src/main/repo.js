'use strict';
// Lecture et écriture des données métier. Toutes les colonnes acceptées sont
// listées ici : rien d'autre ne peut être écrit depuis l'interface.
const { get } = require('./db');
const { dateLongue } = require('./format');

const PATIENT_COLS = [
  'titre', 'nom', 'prenom', 'nom_naissance', 'date_naissance', 'adresse1', 'adresse2', 'cp', 'ville',
  'pays', 'telephone', 'mobile', 'email', 'profession', 'situation_familiale', 'nb_enfants', 'mineur',
  'responsable_nom', 'responsable_lien', 'medecin_nom', 'medecin_specialite', 'medecin_adresse',
  'medecin_email', 'medecin_telephone', 'motif', 'notes', 'payeur_nom', 'payeur_adresse1',
  'payeur_adresse2', 'payeur_cp', 'payeur_ville', 'consentement_rgpd', 'lieu_id',
];

const CONSULT_COLS = [
  'patient_id', 'date', 'duree_minutes', 'lieu_id', 'methode', 'protocole', 'problematique',
  'compte_rendu', 'preconisations', 'memo', 'tarif', 'devise_code',
];

const PARAM_TABLES = {
  devises: ['code', 'symbole', 'libelle', 'decimales', 'par_defaut', 'actif'],
  lieux: ['code', 'nom', 'adresse1', 'adresse2', 'cp', 'ville', 'pays', 'devise_id', 'taux_tva', 'tarif', 'modele_id', 'compte_micro', 'actif'],
  methodes: ['libelle', 'actif'],
  modes_reglement: ['libelle', 'actif'],
  protocoles: ['nom', 'texte', 'methode'],
};

const PRATICIEN_COLS = [
  'titre', 'nom', 'prenom', 'nom_cabinet', 'specialite', 'adresse1', 'adresse2', 'cp', 'ville',
  'telephone', 'email', 'site', 'siret', 'tva_intra', 'adeli', 'logo', 'signature',
];

function pick(obj, cols) {
  const out = {};
  for (const c of cols) {
    if (Object.prototype.hasOwnProperty.call(obj, c)) {
      let v = obj[c];
      if (v === '') v = null;
      if (typeof v === 'boolean') v = v ? 1 : 0;
      out[c] = v;
    }
  }
  return out;
}

function insert(table, data) {
  const cols = Object.keys(data);
  const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => '@' + c).join(', ')})`;
  return get().prepare(sql).run(data).lastInsertRowid;
}

function update(table, id, data, extra = '') {
  const cols = Object.keys(data);
  if (!cols.length) return;
  const sql = `UPDATE ${table} SET ${cols.map((c) => `${c} = @${c}`).join(', ')}${extra} WHERE id = @__id`;
  get().prepare(sql).run({ ...data, __id: id });
}

// ---------- Patients ----------

function normalizeSearch(s) {
  return String(s || '').trim().replace(/[%_]/g, '');
}

function listPatients({ q = '', limit = 200 } = {}) {
  const term = normalizeSearch(q);
  const like = `%${term}%`;
  return get()
    .prepare(
      `SELECT p.id, p.titre, p.nom, p.prenom, p.date_naissance, p.ville, p.mobile, p.email,
              (SELECT max(date) FROM consultations c WHERE c.patient_id = p.id) AS derniere_consultation,
              (SELECT count(*) FROM consultations c WHERE c.patient_id = p.id) AS nb_consultations
         FROM patients p
        WHERE (@term = '' OR p.nom LIKE @like OR p.prenom LIKE @like
               OR (p.nom || ' ' || ifnull(p.prenom,'')) LIKE @like
               OR (ifnull(p.prenom,'') || ' ' || p.nom) LIKE @like
               OR p.email LIKE @like OR p.mobile LIKE @like)
        ORDER BY derniere_consultation IS NULL, derniere_consultation DESC, p.nom, p.prenom
        LIMIT @limit`
    )
    .all({ term, like, limit });
}

function getPatient(id) {
  return get().prepare('SELECT * FROM patients WHERE id = ?').get(id);
}

function savePatient(data) {
  const row = pick(data, PATIENT_COLS);
  if (!row.nom && !data.id) throw new Error('Le nom du patient est obligatoire.');
  if (data.id) {
    update('patients', data.id, row, ", modifie_le = datetime('now')");
    return data.id;
  }
  return insert('patients', row);
}

/** Ce qu'emporte la suppression d'un patient (pour l'avertissement). */
function liensPatient(id) {
  const db = get();
  return {
    consultations: db.prepare('SELECT count(*) n FROM consultations WHERE patient_id = ?').get(id).n,
    factures: db.prepare('SELECT count(*) n FROM factures WHERE patient_id = ?').get(id).n,
    facturesValidees: db.prepare("SELECT count(*) n FROM factures WHERE patient_id = ? AND statut <> 'brouillon'").get(id).n,
  };
}

/** Supprime le patient avec ses consultations, ses factures et son historique. */
function deletePatient(id) {
  get().transaction(() => {
    get().prepare('DELETE FROM factures WHERE patient_id = ?').run(id);
    get().prepare('DELETE FROM consultations WHERE patient_id = ?').run(id);
    get().prepare('DELETE FROM patients WHERE id = ?').run(id);
  })();
}

// ---------- Consultations ----------

function listConsultations({ patientId = null, from = null, to = null, limit = 500 } = {}) {
  return get()
    .prepare(
      `SELECT c.id, c.patient_id, c.date, c.methode, c.protocole, c.problematique, c.tarif, c.devise_code,
              l.nom AS lieu, p.nom, p.prenom
         FROM consultations c
         JOIN patients p ON p.id = c.patient_id
         LEFT JOIN lieux l ON l.id = c.lieu_id
        WHERE (@patientId IS NULL OR c.patient_id = @patientId)
          AND (@from IS NULL OR c.date >= @from)
          AND (@to IS NULL OR c.date <= @to)
        ORDER BY c.date DESC, c.id DESC
        LIMIT @limit`
    )
    .all({ patientId, from, to, limit });
}

function getConsultation(id) {
  return get().prepare('SELECT * FROM consultations WHERE id = ?').get(id);
}

function saveConsultation(data) {
  const row = pick(data, CONSULT_COLS);
  const db = get();
  return db.transaction(() => {
    let id = data.id;
    if (id) {
      update('consultations', id, row, ", modifie_le = datetime('now')");
    } else {
      if (!row.patient_id || !row.date) throw new Error('Patient et date obligatoires.');
      id = insert('consultations', row);
    }
    syncBrouillon(id);
    if (data.reglement && data.reglement.mode) saveReglement(id, data.reglement);
    return id;
  })();
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Taux de TVA applicable : celui du lieu, sinon le taux par défaut, sinon 0. */
function tauxTva(lieuId) {
  const l = lieuId ? get().prepare('SELECT taux_tva FROM lieux WHERE id = ?').get(lieuId) : null;
  if (l && l.taux_tva != null) return Number(l.taux_tva);
  return Number(getReglage('taux_tva_defaut', 0)) || 0;
}

/** Une facture encore en brouillon suit le tarif, la date et le lieu de sa consultation. */
function syncBrouillon(consultationId) {
  const db = get();
  const f = db.prepare("SELECT id FROM factures WHERE consultation_id = ? AND statut = 'brouillon'").get(consultationId);
  if (!f) return;
  const c = db.prepare('SELECT * FROM consultations WHERE id = ?').get(consultationId);
  const ttc = round2(c.tarif);
  const taux = tauxTva(c.lieu_id);
  const ht = round2(ttc / (1 + taux / 100));
  update('factures', f.id, { date: c.date, lieu_id: c.lieu_id, devise_code: c.devise_code || 'EUR', total_ht: ht, total_taxe: round2(ttc - ht), total_ttc: ttc });
  db.prepare('UPDATE facture_lignes SET prix_ht = ?, taux_taxe = ? WHERE facture_id = ?').run(ht, taux, f.id);
}

/**
 * Enregistre le règlement d'une consultation. Crée si besoin une facture en
 * brouillon (sans numéro) qui sera numérotée à la validation.
 */
function saveReglement(consultationId, reg) {
  const db = get();
  const c = db.prepare('SELECT * FROM consultations WHERE id = ?').get(consultationId);
  let f = db.prepare('SELECT * FROM factures WHERE consultation_id = ? ORDER BY id DESC LIMIT 1').get(consultationId);
  const devise = c.devise_code || 'EUR';
  if (!f) {
    const p = db.prepare('SELECT * FROM patients WHERE id = ?').get(c.patient_id);
    const ttc = round2(c.tarif);
    const taux = tauxTva(c.lieu_id);
    const ht = round2(ttc / (1 + taux / 100));
    const fid = insert('factures', {
      date: c.date, patient_id: c.patient_id, consultation_id: c.id, lieu_id: c.lieu_id,
      destinataire_nom: p.payeur_nom || [p.nom, p.prenom].filter(Boolean).join(' '),
      destinataire_adresse1: p.payeur_nom ? p.payeur_adresse1 : p.adresse1,
      destinataire_adresse2: p.payeur_nom ? p.payeur_adresse2 : p.adresse2,
      destinataire_cp: p.payeur_nom ? p.payeur_cp : p.cp,
      destinataire_ville: p.payeur_nom ? p.payeur_ville : p.ville,
      devise_code: devise, total_ht: ht, total_taxe: round2(ttc - ht), total_ttc: ttc, statut: 'brouillon',
    });
    insert('facture_lignes', {
      facture_id: fid, ordre: 0,
      designation: `Séance${c.methode ? ' ' + c.methode : ''} du ${dateLongue(c.date)}.`,
      quantite: 1, prix_ht: ht, taux_taxe: taux,
    });
    f = db.prepare('SELECT * FROM factures WHERE id = ?').get(fid);
  }
  const pay = {
    facture_id: f.id,
    date: reg.date || c.date,
    montant: round2(reg.montant != null ? reg.montant : f.total_ttc),
    devise_code: f.devise_code,
    mode: reg.mode,
    num_cheque: reg.num_cheque || null,
    banque: reg.banque || null,
    titulaire: reg.titulaire || null,
  };
  const existing = db.prepare('SELECT id FROM paiements WHERE facture_id = ? ORDER BY id LIMIT 1').get(f.id);
  if (existing) update('paiements', existing.id, pay);
  else insert('paiements', pay);
}

/** Séances du patient qui n'ont pas encore d'encaissement. */
function consultationsSansEncaissement(patientId) {
  return get()
    .prepare(
      `SELECT c.id, c.date, c.methode, c.tarif, c.devise_code, c.lieu_id FROM consultations c
        WHERE c.patient_id = ? AND NOT EXISTS (SELECT 1 FROM factures f WHERE f.consultation_id = c.id)
        ORDER BY c.date DESC, c.id DESC`
    )
    .all(patientId);
}

/**
 * Crée un encaissement saisi à la main : une facture en brouillon (une ligne)
 * et son paiement. Il peut être lié à une séance ou non.
 */
function createEncaissement(d) {
  const db = get();
  const p = db.prepare('SELECT * FROM patients WHERE id = ?').get(d.patient_id);
  if (!p) throw new Error('Patient introuvable.');
  const ttc = round2(Number(d.montant));
  if (!(ttc > 0)) throw new Error('Le montant doit être supérieur à zéro.');
  if (!d.date) throw new Error('La date est obligatoire.');
  const c = d.consultation_id ? db.prepare('SELECT * FROM consultations WHERE id = ? AND patient_id = ?').get(d.consultation_id, d.patient_id) : null;
  if (d.consultation_id && !c) throw new Error('Séance introuvable.');
  if (c && db.prepare('SELECT 1 FROM factures WHERE consultation_id = ?').get(c.id)) throw new Error('Cette séance a déjà un encaissement.');
  const lieuId = d.lieu_id || (c && c.lieu_id) || p.lieu_id || null;
  const taux = d.taux_tva != null && d.taux_tva !== '' ? Number(d.taux_tva) : tauxTva(lieuId);
  const ht = round2(ttc / (1 + taux / 100));
  const devise = d.devise_code || (c && c.devise_code) || 'EUR';
  const designation = (d.designation || '').trim() || (c ? `Séance${c.methode ? ' ' + c.methode : ''} du ${dateLongue(c.date)}.` : 'Prestation');
  return db.transaction(() => {
    if (c) db.prepare('UPDATE consultations SET tarif = ?, devise_code = ? WHERE id = ?').run(ttc, devise, c.id);
    const fid = insert('factures', {
      date: d.date, patient_id: p.id, consultation_id: c ? c.id : null, lieu_id: lieuId,
      destinataire_nom: p.payeur_nom || [p.nom, p.prenom].filter(Boolean).join(' '),
      destinataire_adresse1: p.payeur_nom ? p.payeur_adresse1 : p.adresse1,
      destinataire_adresse2: p.payeur_nom ? p.payeur_adresse2 : p.adresse2,
      destinataire_cp: p.payeur_nom ? p.payeur_cp : p.cp,
      destinataire_ville: p.payeur_nom ? p.payeur_ville : p.ville,
      devise_code: devise, total_ht: ht, total_taxe: round2(ttc - ht), total_ttc: ttc, statut: 'brouillon',
    });
    insert('facture_lignes', { facture_id: fid, ordre: 0, designation, quantite: 1, prix_ht: ht, taux_taxe: taux });
    if (d.mode) {
      insert('paiements', {
        facture_id: fid, date: d.date_paiement || d.date, montant: ttc, devise_code: devise, mode: d.mode,
        num_cheque: d.num_cheque || null, banque: d.banque || null, titulaire: d.titulaire || null,
      });
    }
    return fid;
  })();
}

/** Règlement déjà saisi pour une consultation (le premier paiement trouvé). */
function getReglementConsultation(consultationId) {
  return get()
    .prepare(
      `SELECT p.date, p.montant, p.mode, p.num_cheque, p.banque, p.titulaire, f.statut, f.numero
         FROM paiements p JOIN factures f ON f.id = p.facture_id
        WHERE f.consultation_id = ? ORDER BY p.id LIMIT 1`
    )
    .get(consultationId) || null;
}

/**
 * État des règlements d'un patient : factures non soldées et séances avec un
 * tarif mais sans règlement (hors historique importé de Consult).
 */
function etatReglements(patientId) {
  const db = get();
  const impayes = db
    .prepare(
      `SELECT f.id, f.numero, f.date, f.devise_code, f.total_ttc,
              f.total_ttc - ifnull((SELECT sum(montant) FROM paiements p WHERE p.facture_id = f.id), 0) AS reste
         FROM factures f
        WHERE f.patient_id = ? AND f.statut <> 'avoir'
          AND f.total_ttc - ifnull((SELECT sum(montant) FROM paiements p WHERE p.facture_id = f.id), 0) > 0.005
        ORDER BY f.date`
    )
    .all(patientId);
  const nonReglees = db
    .prepare(
      `SELECT c.id, c.date, c.tarif AS reste, c.devise_code
         FROM consultations c
        WHERE c.patient_id = ? AND c.legacy_id IS NULL AND ifnull(c.tarif, 0) > 0
          AND NOT EXISTS (SELECT 1 FROM factures f WHERE f.consultation_id = c.id)
        ORDER BY c.date`
    )
    .all(patientId);
  const items = [
    ...impayes.map((f) => ({ date: f.date, numero: f.numero, reste: round2(f.reste), devise: f.devise_code })),
    ...nonReglees.map((c) => ({ date: c.date, numero: null, reste: round2(c.reste), devise: c.devise_code || 'EUR' })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const totals = {};
  for (const it of items) totals[it.devise] = round2((totals[it.devise] || 0) + it.reste);
  return { aJour: items.length === 0, items, totals };
}

/** Consultations d'un patient avec tout leur contenu, pour l'historique. */
function historiquePatient(patientId, excludeId = null) {
  return get()
    .prepare(
      `SELECT c.id, c.date, c.methode, c.protocole, c.problematique, c.compte_rendu, c.preconisations, c.memo,
              c.tarif, c.devise_code, l.nom AS lieu
         FROM consultations c LEFT JOIN lieux l ON l.id = c.lieu_id
        WHERE c.patient_id = ? AND (? IS NULL OR c.id <> ?)
        ORDER BY c.date DESC, c.id DESC`
    )
    .all(patientId, excludeId, excludeId);
}

/** Supprime la séance et la facture qui lui est liée. */
function deleteConsultation(id) {
  get().transaction(() => {
    get().prepare('DELETE FROM factures WHERE consultation_id = ?').run(id);
    get().prepare('DELETE FROM consultations WHERE id = ?').run(id);
  })();
}

/** Supprime un encaissement : la facture, ses lignes et ses paiements. */
function deleteFacture(id) {
  get().transaction(() => {
    get().prepare('DELETE FROM factures WHERE avoir_de = ?').run(id);
    get().prepare('DELETE FROM factures WHERE id = ?').run(id);
  })();
}

// ---------- Historique financier (lecture seule en V1) ----------

function listFacturesPatient(patientId) {
  return get()
    .prepare(
      `SELECT f.id, f.numero, f.date, f.total_ht, f.total_taxe, f.total_ttc, f.devise_code, f.statut,
              (SELECT group_concat(designation, ' / ') FROM facture_lignes WHERE facture_id = f.id) AS designation,
              (SELECT group_concat(ifnull(mode,''), ', ') FROM paiements WHERE facture_id = f.id) AS modes,
              (SELECT max(date) FROM paiements WHERE facture_id = f.id) AS paye_le
         FROM factures f
        WHERE f.patient_id = ?
        ORDER BY f.date DESC, f.id DESC`
    )
    .all(patientId);
}

function ajouterJournal(patientId, intitule) {
  insert('journal', { patient_id: patientId, date: new Date().toISOString().slice(0, 10), intitule });
}

function listJournalPatient(patientId) {
  return get().prepare('SELECT date, intitule FROM journal WHERE patient_id = ? ORDER BY date DESC, id DESC').all(patientId);
}

// ---------- Paramètres ----------

function listParam(table) {
  if (!PARAM_TABLES[table]) throw new Error('Table inconnue');
  const order = table === 'protocoles' ? 'nom' : table === 'lieux' ? 'nom' : table === 'devises' ? 'code' : 'libelle';
  return get().prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
}

function saveParam(table, data) {
  const cols = PARAM_TABLES[table];
  if (!cols) throw new Error('Table inconnue');
  const row = pick(data, cols);
  const db = get();
  return db.transaction(() => {
    let id = data.id;
    if (id) update(table, id, row);
    else id = insert(table, row);
    if (table === 'devises' && row.par_defaut) {
      db.prepare('UPDATE devises SET par_defaut = 0 WHERE id <> ?').run(id);
    }
    return id;
  })();
}

function deleteParam(table, id) {
  if (!PARAM_TABLES[table]) throw new Error('Table inconnue');
  try {
    get().prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
  } catch (e) {
    if (String(e.code).startsWith('SQLITE_CONSTRAINT')) {
      throw new Error('Cet élément est utilisé ailleurs : désactivez-le plutôt que de le supprimer.');
    }
    throw e;
  }
}

function getPraticien() {
  const p = get().prepare('SELECT * FROM praticien WHERE id = 1').get();
  return {
    ...p,
    logo: p.logo ? Buffer.from(p.logo).toString('base64') : null,
    signature: p.signature ? Buffer.from(p.signature).toString('base64') : null,
  };
}

function savePraticien(data) {
  const row = pick(data, PRATICIEN_COLS);
  for (const k of ['logo', 'signature']) {
    if (typeof row[k] === 'string') row[k] = Buffer.from(row[k], 'base64');
  }
  update('praticien', 1, row);
}

// ---------- Franchise de TVA et plafond micro-entreprise ----------

// Seuils 2026-2028 pour les prestations de services (modifiables dans les paramètres).
const FRANCHISE_DEFAUT = { active: false, seuil: 37500, seuil_majore: 41250, plafond_micro: 83600 };

function getFranchise() {
  return { ...FRANCHISE_DEFAUT, ...getReglage('franchise', {}) };
}

function saveFranchise(conf) {
  const n = (v, d) => (v === '' || v == null || Number.isNaN(Number(v)) ? d : Number(v));
  setReglage('franchise', {
    active: !!conf.active,
    seuil: n(conf.seuil, FRANCHISE_DEFAUT.seuil),
    seuil_majore: n(conf.seuil_majore, FRANCHISE_DEFAUT.seuil_majore),
    plafond_micro: n(conf.plafond_micro, FRANCHISE_DEFAUT.plafond_micro),
  });
  return getFranchise();
}

/**
 * Chiffre d'affaires encaissé (en euros) sur une année civile, pour les lieux
 * qui comptent pour la micro-entreprise. Les encaissements sans lieu comptent.
 */
function caMicro(annee) {
  const r = get()
    .prepare(
      `SELECT ifnull(sum(p.montant), 0) AS ca FROM paiements p
         JOIN factures f ON f.id = p.facture_id
         LEFT JOIN lieux l ON l.id = f.lieu_id
        WHERE p.devise_code = 'EUR' AND substr(p.date, 1, 4) = ?
          AND ifnull(l.compte_micro, 1) = 1 AND ifnull(p.mode, '') <> 'Acte gratuit'`
    )
    .get(String(annee));
  return round2(r.ca);
}

function etatFranchise(now = new Date()) {
  const conf = getFranchise();
  const annee = now.getFullYear();
  return { ...conf, annee, ca: caMicro(annee), caPrecedent: caMicro(annee - 1) };
}

function getReglage(cle, defaut = null) {
  const r = get().prepare('SELECT valeur FROM reglages WHERE cle = ?').get(cle);
  return r ? JSON.parse(r.valeur) : defaut;
}

function setReglage(cle, valeur) {
  get()
    .prepare('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur')
    .run(cle, JSON.stringify(valeur));
}

function stats() {
  const db = get();
  return {
    patients: db.prepare('SELECT count(*) n FROM patients').get().n,
    consultations: db.prepare('SELECT count(*) n FROM consultations').get().n,
    factures: db.prepare('SELECT count(*) n FROM factures').get().n,
  };
}

module.exports = {
  listPatients, getPatient, savePatient, deletePatient, liensPatient,
  listConsultations, getConsultation, saveConsultation, deleteConsultation, deleteFacture,
  consultationsSansEncaissement, createEncaissement,
  getReglementConsultation, etatReglements, historiquePatient,
  listFacturesPatient, listJournalPatient, ajouterJournal,
  listParam, saveParam, deleteParam, getPraticien, savePraticien,
  getReglage, setReglage, stats, getFranchise, saveFranchise, etatFranchise,
  PARAM_TABLES,
};
