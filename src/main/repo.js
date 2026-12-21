'use strict';
// Lecture et écriture des données métier. Toutes les colonnes acceptées sont
// listées ici : rien d'autre ne peut être écrit depuis l'interface.
const { get } = require('./db');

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
  lieux: ['code', 'nom', 'adresse1', 'adresse2', 'cp', 'ville', 'pays', 'devise_id', 'taux_tva', 'tarif', 'actif'],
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

function deletePatient(id) {
  const nbFactures = get().prepare("SELECT count(*) n FROM factures WHERE patient_id = ? AND statut <> 'brouillon'").get(id).n;
  if (nbFactures > 0) {
    throw new Error('Ce patient a des factures validées : il ne peut pas être supprimé.');
  }
  get().prepare('DELETE FROM patients WHERE id = ?').run(id);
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
  if (data.id) {
    update('consultations', data.id, row, ", modifie_le = datetime('now')");
    return data.id;
  }
  if (!row.patient_id || !row.date) throw new Error('Patient et date obligatoires.');
  return insert('consultations', row);
}

function deleteConsultation(id) {
  const linked = get().prepare("SELECT count(*) n FROM factures WHERE consultation_id = ? AND statut <> 'brouillon'").get(id).n;
  if (linked > 0) throw new Error('Cette consultation est facturée : elle ne peut pas être supprimée.');
  get().prepare('DELETE FROM consultations WHERE id = ?').run(id);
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
  listPatients, getPatient, savePatient, deletePatient,
  listConsultations, getConsultation, saveConsultation, deleteConsultation,
  listFacturesPatient, listJournalPatient,
  listParam, saveParam, deleteParam, getPraticien, savePraticien,
  getReglage, setReglage, stats,
  PARAM_TABLES,
};
