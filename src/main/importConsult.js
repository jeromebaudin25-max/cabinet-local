'use strict';
// Import des exports de tables du logiciel Consult (fichiers .xlsx exportés
// depuis la base HFSQL, une table par fichier, plus EXPORTFICHIER.JSON).
// Chaque fichier est reconnu par ses colonnes, pas par son nom.
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { get } = require('./db');
const { rtfToText } = require('./rtf');

const SIGNATURES = {
  patients: ['IDPatient', 'NOMPRENOM', 'DATE_CREA'],
  consultations: ['IDCONSULT', 'CONSULT1', 'IDPatient'],
  honoraires: ['IDHONORAIRE', 'NUMERO', 'MONTANT'],
  connexes: ['IDConnexe', 'NOMPRENOM', 'IDPatient'],
  actions: ['IDACTION', 'Intitulé', 'IDPatient'],
  protocoles: ['IDPROTOCOLE', 'NOM_PROTOC', 'PROTOC'],
  pratiques: ['IDPRAT', 'PRATIQUE'],
};

/** Valeur nettoyée : chaînes vides, "NULL" et "-1" deviennent null. */
function clean(v) {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.richText) v = v.richText.map((t) => t.text).join('');
    else if (v.text != null) v = v.text;
    else if (v.result != null) v = v.result;
    else return null;
  }
  if (typeof v === 'string') {
    const t = v.trim();
    if (t === '' || t === 'NULL' || t === '-1') return null;
    return t;
  }
  return v;
}

function text(v) {
  const c = clean(v);
  if (c == null) return null;
  if (typeof c === 'string') {
    const t = (rtfToText(c) || '').trim();
    return t && !/^(null|-1)$/i.test(t) ? t : null;
  }
  return String(c);
}

function num(v) {
  const c = clean(v);
  if (c == null) return null;
  const n = typeof c === 'number' ? c : parseFloat(String(c).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** Date au format AAAA-MM-JJ. Les dates Excel arrivent en UTC minuit. */
function isoDate(v) {
  const c = clean(v);
  if (c == null) return null;
  if (c instanceof Date) {
    if (Number.isNaN(c.getTime())) return null;
    return `${c.getUTCFullYear()}-${pad(c.getUTCMonth() + 1)}-${pad(c.getUTCDate())}`;
  }
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(c);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const m2 = /^(\d{4})-(\d{2})-(\d{2})/.exec(c);
  if (m2) return m2[0];
  return null;
}

function bool(v) {
  const c = clean(v);
  return c === 1 || c === true || c === '1' ? 1 : 0;
}

async function readXlsx(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };
  const headers = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col - 1] = clean(cell.value) == null ? null : String(clean(cell.value));
  });
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, idx) => {
    if (idx === 1) return;
    const o = {};
    headers.forEach((h, k) => {
      if (h) o[h] = row.getCell(k + 1).value;
    });
    rows.push(o);
  });
  return { headers, rows };
}

function detect(headers) {
  const set = new Set(headers.filter(Boolean));
  // Ordre important : la table Connexe contient aussi IDPatient et NOMPRENOM.
  for (const kind of ['consultations', 'honoraires', 'connexes', 'actions', 'protocoles', 'pratiques', 'patients']) {
    if (SIGNATURES[kind].every((h) => set.has(h))) return kind;
  }
  return null;
}

/** Analyse les fichiers choisis et dit ce qui a été reconnu, sans rien importer. */
async function analyse(files) {
  const found = {};
  const ignored = [];
  let praticienJson = null;
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (ext === '.json') {
      try {
        const data = JSON.parse(fs.readFileSync(f, 'utf8'));
        const key = Object.keys(data).find((k) => /PRATICIEN/i.test(k));
        if (key && Array.isArray(data[key]) && data[key][0]) {
          praticienJson = data[key][0];
          continue;
        }
      } catch (e) { /* fichier ignoré */ }
      ignored.push(path.basename(f));
      continue;
    }
    if (ext !== '.xlsx') {
      ignored.push(path.basename(f));
      continue;
    }
    const { headers, rows } = await readXlsx(f);
    const kind = detect(headers);
    if (!kind) {
      ignored.push(path.basename(f));
      continue;
    }
    found[kind] = { file: f, rows };
  }
  const resume = {};
  for (const [k, v] of Object.entries(found)) resume[k] = v.rows.length;
  if (praticienJson) resume.praticien = 1;
  return { found, praticienJson, resume, ignored };
}

function deviseCode(symbole, defaut) {
  const s = clean(symbole);
  if (!s) return defaut;
  if (s === '€' || /^eur/i.test(s)) return 'EUR';
  if (/^(chf|fr\.?|sfr)/i.test(s)) return 'CHF';
  return String(s).toUpperCase().slice(0, 5);
}

function isEmpty() {
  const db = get();
  return db.prepare('SELECT (SELECT count(*) FROM patients) + (SELECT count(*) FROM factures) AS n').get().n === 0;
}

function viderDonnees() {
  const db = get();
  db.transaction(() => {
    db.exec(`DELETE FROM paiements; DELETE FROM facture_lignes; DELETE FROM factures;
             DELETE FROM journal; DELETE FROM consultations; DELETE FROM patients;`);
  })();
}

/** Import complet. La base doit être vide de patients et de factures. */
async function importer(files, onProgress = () => {}) {
  if (!isEmpty()) {
    throw new Error('La base contient déjà des patients ou des factures. Videz-la avant de réimporter.');
  }
  const { found, praticienJson, resume, ignored } = await analyse(files);
  if (!found.patients) throw new Error("L'export de la table Patient est indispensable.");
  const db = get();
  const report = { ...resume, ignored, avertissements: [] };

  const defaultDevise = (db.prepare('SELECT code FROM devises WHERE par_defaut = 1').get() || { code: 'EUR' }).code;

  db.transaction(() => {
    // ---- Lieux : un par code cabinet (A, B, C…) ----
    const lieuByCode = new Map();
    for (const l of db.prepare('SELECT id, code FROM lieux').all()) if (l.code) lieuByCode.set(l.code, l.id);
    const pj = praticienJson || {};
    const lieuId = (code) => {
      const c = clean(code);
      if (!c) return null;
      if (lieuByCode.has(c)) return lieuByCode.get(c);
      const prefix = c === 'A' ? '' : `${c}_`;
      const adr = {
        adresse1: clean(pj[`${prefix}ADD1`]), adresse2: clean(pj[`${prefix}ADD2`]),
        cp: clean(pj[`${prefix}CP`]), ville: clean(pj[`${prefix}Ville`] ?? pj[`${prefix}VILLE`]),
      };
      const dev = db.prepare('SELECT id FROM devises WHERE par_defaut = 1').get();
      const id = db.prepare(
        `INSERT INTO lieux (code, nom, adresse1, adresse2, cp, ville, devise_id) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(c, `Cabinet ${c}${adr.ville ? ' (' + adr.ville + ')' : ''}`, adr.adresse1, adr.adresse2, adr.cp, adr.ville, dev ? dev.id : null).lastInsertRowid;
      lieuByCode.set(c, id);
      return id;
    };

    // ---- Praticien ----
    if (praticienJson) {
      db.prepare(
        `UPDATE praticien SET titre=@titre, nom=@nom, prenom=@prenom, nom_cabinet=@nom_cabinet, specialite=@specialite,
           adresse1=@adresse1, adresse2=@adresse2, cp=@cp, ville=@ville, telephone=@telephone, email=@email,
           site=@site, siret=@siret, tva_intra=@tva_intra, adeli=@adeli WHERE id = 1`
      ).run({
        titre: clean(pj.Titre), nom: clean(pj.NOM), prenom: clean(pj.PRENOM), nom_cabinet: clean(pj.NOM_CABINET),
        specialite: clean(pj.ACCROCHE), adresse1: clean(pj.ADD1), adresse2: clean(pj.ADD2), cp: clean(pj.CP),
        ville: clean(pj.VILLE), telephone: clean(pj.TelephoneFrance), email: clean(pj.Adresseemail),
        site: clean(pj.SITE), siret: clean(pj.SIRET), tva_intra: clean(pj.NUM_TVA),
        adeli: clean(pj.NUM_ADELI) === '0' || clean(pj.NUM_ADELI) === 0 ? null : clean(pj.NUM_ADELI),
      });
      if (pj.Flag_TVA && pj.TAUX_TVA) {
        db.prepare("INSERT INTO reglages (cle, valeur) VALUES ('taux_tva_defaut', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur")
          .run(JSON.stringify(Number(pj.TAUX_TVA)));
      }
      if (pj.COMPTEUR) {
        db.prepare("INSERT INTO reglages (cle, valeur) VALUES ('compteur_facture', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur")
          .run(JSON.stringify(Number(pj.COMPTEUR)));
      }
    }

    // ---- Méthodes ----
    const addMethode = db.prepare('INSERT OR IGNORE INTO methodes (libelle) VALUES (?)');
    if (found.pratiques) for (const r of found.pratiques.rows) { const m = clean(r.PRATIQUE); if (m) addMethode.run(m); }

    // ---- Protocoles ----
    if (found.protocoles) {
      const ins = db.prepare('INSERT INTO protocoles (legacy_id, nom, texte, methode) VALUES (?, ?, ?, ?)');
      for (const r of found.protocoles.rows) {
        const nom = clean(r.NOM_PROTOC);
        if (nom) ins.run(num(r.IDPROTOCOLE), nom, text(r.PROTOC), clean(r.METHODE));
      }
    }

    // ---- Patients ----
    onProgress('Patients');
    const insP = db.prepare(`INSERT INTO patients (
        legacy_id, titre, nom, prenom, nom_naissance, date_naissance, adresse1, adresse2, cp, ville, pays,
        telephone, mobile, email, profession, situation_familiale, nb_enfants, mineur, responsable_nom,
        responsable_lien, medecin_nom, medecin_specialite, medecin_email, medecin_telephone, motif, notes,
        consentement_rgpd, lieu_id, cree_le)
      VALUES (@legacy_id, @titre, @nom, @prenom, @nom_naissance, @date_naissance, @adresse1, @adresse2, @cp, @ville, @pays,
        @telephone, @mobile, @email, @profession, @situation_familiale, @nb_enfants, @mineur, @responsable_nom,
        @responsable_lien, @medecin_nom, @medecin_specialite, @medecin_email, @medecin_telephone, @motif, @notes,
        @consentement_rgpd, @lieu_id, @cree_le)`);
    const patientByLegacy = new Map();
    for (const r of found.patients.rows) {
      const legacy = num(r.IDPatient);
      if (legacy == null || patientByLegacy.has(legacy)) continue;
      const situation = clean(r.SITUAT_FAMILLE);
      const id = insP.run({
        legacy_id: legacy,
        titre: clean(r.Titre),
        nom: clean(r.NOM) || '(sans nom)',
        prenom: clean(r.PRENOM),
        nom_naissance: clean(r.NOM_JF),
        date_naissance: isoDate(r.DATE_NAIS),
        adresse1: clean(r.ADD1), adresse2: clean(r.ADD2), cp: clean(r.CP), ville: clean(r.VILLE),
        pays: clean(r.PAYS),
        telephone: clean(r.TelephoneFrance), mobile: clean(r.Mobile), email: clean(r.Adresseemail),
        profession: clean(r.PROFESSION),
        situation_familiale: situation && /non renseign/i.test(situation) ? null : situation,
        nb_enfants: num(r.NBRE_ENFANT) || null,
        mineur: bool(r.Flag_Mineur),
        responsable_nom: clean(r.NOM_RESP), responsable_lien: clean(r.LIEN_RESP),
        medecin_nom: clean(r.NOM_MED),
        medecin_specialite: clean(r.SPE_MED) || clean(r.TITRE_MED),
        medecin_email: clean(r.Adresse_email_MED), medecin_telephone: clean(r.TEL_MED2) || clean(r.TEL_MED),
        motif: clean(r.DETAIL_PATHO),
        notes: text(r.POST_IT),
        consentement_rgpd: bool(r.FLAG_RGPD),
        lieu_id: lieuId(r.CABINET),
        cree_le: isoDate(r.DATE_CREA) || isoDate(new Date()),
      }).lastInsertRowid;
      patientByLegacy.set(legacy, id);
    }

    // ---- Destinataires de facture (Connexe) ----
    if (found.connexes) {
      const upd = db.prepare(`UPDATE patients SET payeur_nom=?, payeur_adresse1=?, payeur_adresse2=?, payeur_cp=?, payeur_ville=? WHERE id=?`);
      for (const r of found.connexes.rows) {
        const pid = patientByLegacy.get(num(r.IDPatient));
        if (pid) upd.run(clean(r.NOMPRENOM), clean(r.ADD1), clean(r.ADD2), clean(r.CP), clean(r.VILLE), pid);
      }
    }

    // ---- Devise par encaissement (pour les consultations) ----
    const deviseByHono = new Map();
    if (found.honoraires) {
      for (const r of found.honoraires.rows) deviseByHono.set(num(r.IDHONORAIRE), deviseCode(r.DEVISE, defaultDevise));
    }

    // ---- Consultations ----
    onProgress('Consultations');
    const consultByLegacy = new Map();
    let orphelins = 0;
    if (found.consultations) {
      const insC = db.prepare(`INSERT INTO consultations (
          legacy_id, patient_id, date, lieu_id, methode, protocole, problematique, compte_rendu,
          preconisations, memo, tarif, devise_code, legacy_honoraire_id)
        VALUES (@legacy_id, @patient_id, @date, @lieu_id, @methode, @protocole, @problematique, @compte_rendu,
          @preconisations, @memo, @tarif, @devise_code, @legacy_honoraire_id)`);
      for (const r of found.consultations.rows) {
        const pid = patientByLegacy.get(num(r.IDPatient));
        const date = isoDate(r.DATE1);
        if (!pid || !date) { orphelins++; continue; }
        const methode = clean(r.METHODE1);
        if (methode) addMethode.run(methode);
        const hono = num(r.IDHONORAIRE) || null;
        const memo = [text(r.POST_IT), text(r.TXT_ZL)].filter(Boolean).join('\n\n') || null;
        const id = insC.run({
          legacy_id: num(r.IDCONSULT),
          patient_id: pid,
          date,
          lieu_id: lieuId(r.CABINET),
          methode,
          protocole: clean(r.NOM_PROTOC) || clean(r.NOM_AUTRE),
          problematique: clean(r.PROBLEMATIQUE),
          compte_rendu: text(r.CONSULT1),
          preconisations: text(r.PRECO),
          memo,
          tarif: num(r.HONO1),
          devise_code: (hono && deviseByHono.get(hono)) || defaultDevise,
          legacy_honoraire_id: hono,
        }).lastInsertRowid;
        consultByLegacy.set(num(r.IDCONSULT), id);
      }
    }
    if (orphelins) report.avertissements.push(`${orphelins} consultation(s) sans patient ou sans date ignorée(s).`);

    // ---- Factures et paiements (historique) ----
    if (found.honoraires) {
      onProgress('Factures');
      const insF = db.prepare(`INSERT INTO factures (
          legacy_id, numero, date, patient_id, consultation_id, lieu_id, destinataire_nom, destinataire_adresse1,
          destinataire_adresse2, destinataire_cp, destinataire_ville, devise_code, total_ht, total_taxe, total_ttc, statut)
        VALUES (@legacy_id, @numero, @date, @patient_id, @consultation_id, @lieu_id, @destinataire_nom, @destinataire_adresse1,
          @destinataire_adresse2, @destinataire_cp, @destinataire_ville, @devise_code, @total_ht, @total_taxe, @total_ttc, @statut)`);
      const insL = db.prepare('INSERT INTO facture_lignes (facture_id, ordre, designation, quantite, prix_ht, taux_taxe) VALUES (?, 0, ?, 1, ?, ?)');
      const insPay = db.prepare('INSERT INTO paiements (facture_id, date, montant, devise_code, mode, num_cheque, banque, titulaire) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      const seenNumero = new Set();
      let sansPatient = 0;
      for (const r of found.honoraires.rows) {
        const pid = patientByLegacy.get(num(r.IDPatient)) || null;
        if (!pid) sansPatient++;
        let numero = clean(r.NUMERO);
        if (numero && seenNumero.has(numero)) {
          report.avertissements.push(`Numéro de facture en double : ${numero} (gardé une seule fois).`);
          numero = null;
        }
        if (numero) seenNumero.add(numero);
        const devise = deviseCode(r.DEVISE, defaultDevise);
        const ttc = num(r.MONTANT) || 0;
        const ht = num(r.MONTANTHT) ?? ttc;
        const taxe = num(r.MONTANT_TAXE) ?? 0;
        const nom = [clean(r.NOM), clean(r.PRENOM)].filter(Boolean).join(' ') || clean(r.NOMPRENOM);
        const fid = insF.run({
          legacy_id: num(r.IDHONORAIRE),
          numero,
          date: isoDate(r.FACTURE_DATE) || isoDate(r.DATE_PRESTA) || isoDate(r.DATE_PAIE),
          patient_id: pid,
          consultation_id: consultByLegacy.get(num(r.IDCONSULT)) || null,
          lieu_id: lieuId(r.CABINET),
          destinataire_nom: nom,
          destinataire_adresse1: clean(r.ADD1), destinataire_adresse2: clean(r.ADD2),
          destinataire_cp: clean(r.CP), destinataire_ville: clean(r.VILLE),
          devise_code: devise,
          total_ht: ht, total_taxe: taxe, total_ttc: ttc,
          statut: bool(r.Flag_Avoir) ? 'avoir' : 'validee',
        }).lastInsertRowid;
        insL.run(fid, clean(r.PRESTATION) || 'Prestation', ht, num(r.TAUX_TVA) || 0);
        const datePaie = isoDate(r.DATE_PAIE);
        if (datePaie) {
          insPay.run(fid, datePaie, ttc, devise, clean(r.MODE), clean(r.NUM_CH), clean(r.BQ_PATIENT), clean(r.BQ_TITULAIRE));
        }
        const mode = clean(r.MODE);
        if (mode) db.prepare('INSERT OR IGNORE INTO modes_reglement (libelle) VALUES (?)').run(mode);
      }
      if (sansPatient) report.avertissements.push(`${sansPatient} encaissement(s) sans patient retrouvé (gardés dans l'historique).`);
    }

    // ---- Journal (Actions) ----
    if (found.actions) {
      const insJ = db.prepare('INSERT INTO journal (patient_id, date, intitule) VALUES (?, ?, ?)');
      for (const r of found.actions.rows) {
        const pid = patientByLegacy.get(num(r.IDPatient));
        const date = isoDate(r.DATE);
        const it = clean(r['Intitulé']);
        if (pid && date && it) insJ.run(pid, date, it);
      }
    }
  })();

  const db2 = get();
  report.importes = {
    patients: db2.prepare('SELECT count(*) n FROM patients').get().n,
    consultations: db2.prepare('SELECT count(*) n FROM consultations').get().n,
    factures: db2.prepare('SELECT count(*) n FROM factures').get().n,
    lieux: db2.prepare('SELECT count(*) n FROM lieux').get().n,
  };
  return report;
}

module.exports = { analyse, importer, isEmpty, viderDonnees, _internals: { clean, isoDate, detect, deviseCode } };
