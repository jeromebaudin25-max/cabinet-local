'use strict';
// Tests du cœur du logiciel, avec des données fictives uniquement.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');

const db = require('../src/main/db');
const repo = require('../src/main/repo');
const backup = require('../src/main/backup');
const importConsult = require('../src/main/importConsult');
const { rtfToText } = require('../src/main/rtf');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cabinet-test-'));
const dbFile = path.join(tmp, 'cabinet.cabdb');

async function writeXlsx(file, headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('A');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(headers.map((h) => (r[h] === undefined ? null : r[h])));
  await wb.xlsx.writeFile(file);
  return file;
}

const RTF = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Arial;}}\\viewkind4\\uc1\\pard\\f0\\fs20 S\\\'e9ance tr\\\'e8s calme.\\par Deuxi\\\'e8me ligne \\u8364?\\par }';

test('conversion RTF', () => {
  assert.strictEqual(rtfToText(RTF), 'Séance très calme.\nDeuxième ligne €');
  assert.strictEqual(rtfToText('texte simple'), 'texte simple');
});

test('base chiffrée : mauvais mot de passe refusé', () => {
  db.open(dbFile, 'motdepasse-test');
  db.close();
  assert.throws(() => db.open(dbFile, 'mauvais'), /Mot de passe incorrect/);
  const head = fs.readFileSync(dbFile).subarray(0, 15).toString('latin1');
  assert.notStrictEqual(head, 'SQLite format 3', 'le fichier ne doit pas être lisible en clair');
  db.open(dbFile, 'motdepasse-test');
});

test('patients et consultations', () => {
  const pid = repo.savePatient({ nom: 'DURAND', prenom: 'Léa', date_naissance: '1990-05-02' });
  repo.saveConsultation({ patient_id: pid, date: '2026-12-01', methode: 'HYPNOSE', tarif: 65, devise_code: 'EUR' });
  const found = repo.listPatients({ q: 'léa' });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].nb_consultations, 1);
  assert.strictEqual(repo.listConsultations({ patientId: pid }).length, 1);
  repo.deletePatient(pid);
  assert.strictEqual(repo.stats().consultations, 0);
});

test('règlements : état à jour, brouillon de facture, historique', () => {
  repo.setReglage('taux_tva_defaut', 20);
  const pid = repo.savePatient({ nom: 'PETIT', prenom: 'Jean' });
  const c1 = repo.saveConsultation({ patient_id: pid, date: '2026-12-01', tarif: 60, devise_code: 'EUR', methode: 'EMDR' });
  let etat = repo.etatReglements(pid);
  assert.strictEqual(etat.aJour, false);
  assert.deepStrictEqual(etat.totals, { EUR: 60 });

  repo.saveConsultation({ id: c1, patient_id: pid, date: '2026-12-01', tarif: 60, reglement: { mode: 'CB', montant: 60, date: '2026-12-01' } });
  etat = repo.etatReglements(pid);
  assert.strictEqual(etat.aJour, true);
  const f = db.get().prepare('SELECT * FROM factures WHERE consultation_id = ?').get(c1);
  assert.strictEqual(f.statut, 'brouillon');
  assert.strictEqual(f.numero, null);
  assert.strictEqual(f.total_ttc, 60);
  assert.strictEqual(f.total_ht, 50);
  assert.strictEqual(repo.getReglementConsultation(c1).mode, 'CB');

  // Le tarif change : le brouillon suit, le reste dû apparaît.
  repo.saveConsultation({ id: c1, patient_id: pid, tarif: 70 });
  etat = repo.etatReglements(pid);
  assert.strictEqual(etat.aJour, false);
  assert.deepStrictEqual(etat.totals, { EUR: 10 });

  const c2 = repo.saveConsultation({ patient_id: pid, date: '2026-12-08', tarif: 0 });
  assert.deepStrictEqual(repo.historiquePatient(pid, c2).map((c) => c.id), [c1]);

  repo.deleteConsultation(c1);
  assert.strictEqual(db.get().prepare('SELECT count(*) n FROM factures').get().n, 0);
  repo.deletePatient(pid);
  repo.setReglage('taux_tva_defaut', 0);
});

test('paramètres : une seule devise par défaut', () => {
  const id = repo.saveParam('devises', { code: 'GBP', symbole: '£', par_defaut: 1, actif: 1 });
  const defaults = repo.listParam('devises').filter((d) => d.par_defaut);
  assert.deepStrictEqual(defaults.map((d) => d.id), [id]);
  repo.saveParam('devises', { id: repo.listParam('devises').find((d) => d.code === 'EUR').id, par_defaut: 1 });
});

test('import des exports Consult', async () => {
  const dir = path.join(tmp, 'exports');
  fs.mkdirSync(dir);
  const files = [
    await writeXlsx(path.join(dir, 'p.xlsx'),
      ['N° Enr.', 'IDPatient', 'Titre', 'NOM', 'PRENOM', 'ADD1', 'CP', 'VILLE', 'DATE_NAIS', 'NOMPRENOM', 'CABINET', 'PAYS', 'NOM_MED', 'POST_IT', 'DATE_CREA', 'Flag_Mineur', 'FLAG_RGPD', 'SITUAT_FAMILLE'],
      [
        { 'N° Enr.': 1, IDPatient: 10, Titre: 'Madame', NOM: 'MARTIN', PRENOM: 'Anne', ADD1: '1 rue A', CP: '25300', VILLE: 'PONTARLIER', DATE_NAIS: new Date(Date.UTC(1980, 0, 15)), NOMPRENOM: 'MARTIN Anne', CABINET: 'A', PAYS: 'France', NOM_MED: 'NULL', POST_IT: RTF, DATE_CREA: new Date(Date.UTC(2021, 0, 4)), Flag_Mineur: 0, FLAG_RGPD: 1, SITUAT_FAMILLE: 'non renseignée' },
        { 'N° Enr.': 2, IDPatient: 11, Titre: 'Enfant', NOM: 'MARTIN', PRENOM: 'Paul', NOMPRENOM: 'MARTIN Paul', CABINET: 'B', PAYS: '-1', DATE_CREA: new Date(Date.UTC(2022, 1, 1)), Flag_Mineur: 1 },
      ]),
    await writeXlsx(path.join(dir, 'c.xlsx'),
      ['N° Enr.', 'IDCONSULT', 'DATE1', 'METHODE1', 'CONSULT1', 'IDPatient', 'NOM', 'PRENOM', 'NOM_PROTOC', 'HONO1', 'CABINET', 'IDHONORAIRE', 'NOM_AUTRE', 'PROBLEMATIQUE', 'PRECO', 'POST_IT'],
      [
        { 'N° Enr.': 1, IDCONSULT: 100, DATE1: new Date(Date.UTC(2026, 11, 18)), METHODE1: 'HYPNOSE', CONSULT1: RTF, IDPatient: 10, HONO1: 65, CABINET: 'A', IDHONORAIRE: 500, NOM_AUTRE: 'NULL', PROBLEMATIQUE: 'Stress', PRECO: RTF },
        { 'N° Enr.': 2, IDCONSULT: 101, DATE1: new Date(Date.UTC(2026, 11, 19)), METHODE1: 'EMDR', CONSULT1: '', IDPatient: 11, HONO1: 60, CABINET: 'B', IDHONORAIRE: 501, NOM_AUTRE: 'Protocole perso' },
        { 'N° Enr.': 3, IDCONSULT: 102, DATE1: new Date(Date.UTC(2026, 11, 20)), IDPatient: 999, HONO1: 60, CABINET: 'A', IDHONORAIRE: 0 },
      ]),
    await writeXlsx(path.join(dir, 'h.xlsx'),
      ['N° Enr.', 'IDHONORAIRE', 'IDPatient', 'DATE_PAIE', 'MONTANT', 'MODE', 'NOM', 'PRENOM', 'DATE_PRESTA', 'PRESTATION', 'CABINET', 'NUM_CH', 'BQ_PATIENT', 'BQ_TITULAIRE', 'IDCONSULT', 'DEVISE', 'NUMERO', 'TAUX_TVA', 'MONTANTHT', 'MONTANT_TAXE', 'FACTURE_DATE', 'Flag_Avoir'],
      [
        { IDHONORAIRE: 500, IDPatient: 10, DATE_PAIE: new Date(Date.UTC(2026, 11, 18)), MONTANT: 65, MODE: 'CB', NOM: 'MARTIN', PRENOM: 'Anne', PRESTATION: 'Séance HYPNOSE', CABINET: 'A', IDCONSULT: 100, DEVISE: '€', NUMERO: '20261218/1', TAUX_TVA: 20, MONTANTHT: 54.17, MONTANT_TAXE: 10.83, FACTURE_DATE: new Date(Date.UTC(2026, 11, 18)), Flag_Avoir: 0 },
        { IDHONORAIRE: 501, IDPatient: 11, MONTANT: 60, MODE: 'Chèque', NOM: 'MARTIN', PRENOM: 'Anne', PRESTATION: 'Séance EMDR', CABINET: 'B', IDCONSULT: 101, DEVISE: 'CHF', NUMERO: 'NULL', TAUX_TVA: 0, MONTANTHT: 60, MONTANT_TAXE: 0, FACTURE_DATE: new Date(Date.UTC(2026, 11, 19)), Flag_Avoir: 0 },
      ]),
    await writeXlsx(path.join(dir, 'x.xlsx'),
      ['N° Enr.', 'IDConnexe', 'NOMPRENOM', 'ADD1', 'CP', 'VILLE', 'IDPatient'],
      [{ IDConnexe: 1, NOMPRENOM: 'MARTIN Anne', ADD1: '1 rue A', CP: '25300', VILLE: 'PONTARLIER', IDPatient: 11 }]),
    await writeXlsx(path.join(dir, 'a.xlsx'), ['N° Enr.', 'IDACTION', 'Intitulé', 'DATE', 'IDPatient'],
      [{ IDACTION: 1, 'Intitulé': 'Reçu en séance ce jour', DATE: new Date(Date.UTC(2026, 11, 18)), IDPatient: 10 }]),
    await writeXlsx(path.join(dir, 'pr.xlsx'), ['N° Enr.', 'IDPROTOCOLE', 'NOM_PROTOC', 'PROTOC', 'METHODE'],
      [{ IDPROTOCOLE: 1, NOM_PROTOC: 'Lâcher prise', PROTOC: RTF }]),
    await writeXlsx(path.join(dir, 'm.xlsx'), ['N° Enr.', 'IDPRAT', 'PRATIQUE'], [{ IDPRAT: 1, PRATIQUE: 'PNL' }]),
  ];
  const praticien = path.join(dir, 'EXPORTFICHIER.JSON');
  fs.writeFileSync(praticien, JSON.stringify({ _SOURCE_PRATICIENWD_3: [{ NOM: 'TEST', PRENOM: 'Praticien', ADD1: '2 rue B', CP: '25000', VILLE: 'BESANCON', B_ADD1: '3 rue C', B_CP: '25300', B_Ville: 'PONTARLIER', SIRET: '123', Flag_TVA: 1, TAUX_TVA: 20, COMPTEUR: 42 }] }));
  files.push(praticien);

  const analyse = await importConsult.analyse(files);
  assert.deepStrictEqual(analyse.resume, { patients: 2, consultations: 3, honoraires: 2, connexes: 1, actions: 1, protocoles: 1, pratiques: 1, praticien: 1 });

  const report = await importConsult.importer(files);
  assert.deepStrictEqual(report.importes, { patients: 2, consultations: 2, factures: 2, lieux: 2 });
  assert.ok(report.avertissements.some((a) => /1 consultation/.test(a)));

  const d = db.get();
  const anne = d.prepare("SELECT * FROM patients WHERE prenom = 'Anne'").get();
  assert.strictEqual(anne.date_naissance, '1980-01-15');
  assert.strictEqual(anne.medecin_nom, null, '"NULL" devient vide');
  assert.strictEqual(anne.situation_familiale, null);
  assert.strictEqual(anne.notes, 'Séance très calme.\nDeuxième ligne €');
  const paul = d.prepare("SELECT * FROM patients WHERE prenom = 'Paul'").get();
  assert.strictEqual(paul.pays, null);
  assert.strictEqual(paul.mineur, 1);
  assert.strictEqual(paul.payeur_nom, 'MARTIN Anne');

  const c1 = d.prepare('SELECT * FROM consultations WHERE legacy_id = 100').get();
  assert.strictEqual(c1.compte_rendu, 'Séance très calme.\nDeuxième ligne €');
  assert.strictEqual(c1.date, '2026-12-18');
  const c2 = d.prepare('SELECT * FROM consultations WHERE legacy_id = 101').get();
  assert.strictEqual(c2.protocole, 'Protocole perso');
  assert.strictEqual(c2.devise_code, 'CHF');

  const f1 = d.prepare("SELECT * FROM factures WHERE numero = '20261218/1'").get();
  assert.strictEqual(f1.total_ttc, 65);
  assert.strictEqual(f1.consultation_id, c1.id);
  assert.strictEqual(d.prepare('SELECT count(*) n FROM paiements').get().n, 1, 'pas de paiement sans date');
  assert.strictEqual(d.prepare('SELECT numero FROM factures WHERE legacy_id = 501').get().numero, null);

  const lieuB = d.prepare("SELECT * FROM lieux WHERE code = 'B'").get();
  assert.strictEqual(lieuB.adresse1, '3 rue C');
  assert.strictEqual(repo.getPraticien().siret, '123');
  assert.strictEqual(repo.getReglage('compteur_facture'), 42);
  assert.ok(repo.listParam('methodes').some((m) => m.libelle === 'PNL'));
  assert.strictEqual(repo.listParam('protocoles')[0].texte, 'Séance très calme.\nDeuxième ligne €');

  await assert.rejects(() => importConsult.importer(files), /déjà des patients/);
});

test('sauvegarde chiffrée puis restauration', () => {
  const folder = path.join(tmp, 'sauvegardes');
  const before = repo.stats().patients;
  const file = backup.createBackup(folder, 2);
  assert.notStrictEqual(fs.readFileSync(file).subarray(0, 15).toString('latin1'), 'SQLite format 3');
  assert.ok(db.check(file, 'motdepasse-test'));
  assert.ok(!db.check(file, 'mauvais'));
  repo.savePatient({ nom: 'APRES' });
  backup.restore(file, dbFile, 'motdepasse-test');
  assert.strictEqual(repo.stats().patients, before);
  assert.throws(() => backup.restore(file, dbFile, 'mauvais'), /ne s'ouvre pas/);
});

test('rotation des sauvegardes', () => {
  const folder = path.join(tmp, 'rotation');
  fs.mkdirSync(folder);
  for (let i = 0; i < 4; i++) {
    const f = path.join(folder, `cabinet-sauvegarde-2026-01-0${i + 1}_000000.cabdb`);
    fs.writeFileSync(f, 'x');
    const t = new Date(Date.UTC(2026, 0, i + 1));
    fs.utimesSync(f, t, t);
  }
  backup.createBackup(folder, 3);
  assert.strictEqual(backup.listBackups(folder).length, 3);
  assert.ok(backup.isDue(null, 1));
  assert.ok(!backup.isDue(new Date().toISOString(), 1));
  assert.ok(!backup.isDue(null, 0));
});

test.after(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('factures : modèles, numérotation, mise en page, nom de fichier', () => {
  const factures = require('../src/main/factures');
  const d = db.get();
  const defaut = factures.ensureModeleDefaut();
  assert.ok(factures.listModeles().some((m) => m.par_defaut === 1));

  // Un modèle pour la SAS, attribué à un cabinet.
  const sas = factures.saveModele({ nom: 'SAS', emetteur_nom: 'MA SAS', siret: '999', ville_signature: 'PONTARLIER' });
  const lieuC = repo.saveParam('lieux', { code: 'Z', nom: 'Cabinet Z', modele_id: sas, actif: 1 });
  assert.strictEqual(factures.modelePourLieu(lieuC).nom, 'SAS');
  assert.strictEqual(factures.modelePourLieu(null).par_defaut, 1);
  assert.throws(() => factures.deleteModele(factures.listModeles().find((m) => m.par_defaut === 1).id));
  void defaut;

  // Deux brouillons, validés dans l'ordre des dates à la suite du compteur.
  const pid = repo.savePatient({ nom: 'TEST', prenom: 'Zoé' });
  const c1 = repo.saveConsultation({ patient_id: pid, date: '2026-11-20', lieu_id: lieuC, tarif: 65, reglement: { mode: 'CB', montant: 65, date: '2026-11-20' } });
  const c2 = repo.saveConsultation({ patient_id: pid, date: '2026-11-05', lieu_id: lieuC, tarif: 65, reglement: { mode: 'Chèque', montant: 65, date: '2026-11-05' } });
  const f1 = d.prepare('SELECT id FROM factures WHERE consultation_id = ?').get(c1).id;
  const f2 = d.prepare('SELECT id FROM factures WHERE consultation_id = ?').get(c2).id;

  const liste = factures.listFactures({ from: '2026-11-01', to: '2026-11-30', lieuId: lieuC });
  assert.deepStrictEqual(liste.map((f) => f.id).sort(), [f1, f2].sort());

  const compteur = Number(factures.prochainNumero('2026-11-05').split('/')[1]);
  assert.strictEqual(factures.validerFactures([f1, f2]), 2);
  assert.strictEqual(d.prepare('SELECT numero FROM factures WHERE id = ?').get(f2).numero, `20261105/${compteur}`);
  assert.strictEqual(d.prepare('SELECT numero FROM factures WHERE id = ?').get(f1).numero, `20261120/${compteur + 1}`);
  assert.strictEqual(repo.getReglage('compteur_facture'), compteur + 1);
  assert.strictEqual(factures.validerFactures([f1]), 0, 'une facture validée ne se renumérote pas');

  const html = factures.documentHtml([f2, f1]);
  assert.ok(html.includes('MA SAS') && html.includes(`20261105/${compteur}`) && html.includes('TEST'));
  assert.strictEqual(factures.nomFichier(f2), `20261105_${compteur}-[Z]-(TEST Zoé).pdf`);
});

test('sauvegarde programmée à 22h', () => {
  const d = (h, m = 0, j = 22) => new Date(2026, 11, j, h, m);
  assert.ok(!backup.isScheduledDue(null, '22:00', d(21, 59)));
  assert.ok(backup.isScheduledDue(null, '22:00', d(22, 0)));
  assert.ok(backup.isScheduledDue(d(9).toISOString(), '22:00', d(22, 5)), 'sauvegarde du matin : celle de 22h reste due');
  assert.ok(!backup.isScheduledDue(d(22, 1).toISOString(), '22:00', d(23, 30)), 'une seule fois par jour');
  assert.ok(backup.isScheduledDue(d(22, 1, 21).toISOString(), '22:00', d(22, 1)), 'le lendemain, de nouveau due');
  assert.ok(!backup.isScheduledDue(null, '', d(23)), 'heure vide : désactivée');
});

test('suppressions : encaissement, séance, patient', () => {
  const factures = require('../src/main/factures');
  const d = db.get();
  const n = (t) => d.prepare(`SELECT count(*) n FROM ${t}`).get().n;
  const pid = repo.savePatient({ nom: 'SUPPR', prenom: 'Léa' });
  const c1 = repo.saveConsultation({ patient_id: pid, date: '2026-12-01', tarif: 60, reglement: { mode: 'CB', montant: 60, date: '2026-12-01' } });
  const c2 = repo.saveConsultation({ patient_id: pid, date: '2026-12-08', tarif: 60, reglement: { mode: 'CB', montant: 60, date: '2026-12-08' } });
  const c3 = repo.saveConsultation({ patient_id: pid, date: '2026-12-15', tarif: 60, reglement: { mode: 'CB', montant: 60, date: '2026-12-15' } });
  const fid = (c) => d.prepare('SELECT id FROM factures WHERE consultation_id = ?').get(c).id;
  factures.validerFactures([fid(c1), fid(c2), fid(c3)]);
  const avant = { f: n('factures'), p: n('paiements'), c: n('consultations') };

  repo.deleteFacture(fid(c1));
  assert.strictEqual(n('factures'), avant.f - 1);
  assert.strictEqual(n('paiements'), avant.p - 1);
  assert.strictEqual(n('consultations'), avant.c, 'la séance reste');

  repo.deleteConsultation(c2);
  assert.strictEqual(n('consultations'), avant.c - 1);
  assert.strictEqual(n('factures'), avant.f - 2);

  assert.deepStrictEqual(repo.liensPatient(pid), { consultations: 2, factures: 1, facturesValidees: 1 });
  repo.deletePatient(pid);
  assert.strictEqual(n('consultations'), avant.c - 3);
  assert.strictEqual(n('factures'), avant.f - 3);
  assert.strictEqual(n('paiements'), avant.p - 3);
});

test('villes par code postal (France et Suisse)', () => {
  const { villesPourCP } = require('../src/main/codesPostaux');
  assert.ok(villesPourCP('25300', 'France').includes('PONTARLIER'));
  assert.ok(villesPourCP('25000', '').includes('BESANCON'));
  assert.ok(villesPourCP('2300', 'Suisse').includes('LA CHAUX-DE-FONDS'));
  assert.ok(villesPourCP('1400', '').includes('YVERDON-LES-BAINS'));
  assert.deepStrictEqual(villesPourCP('253', 'France'), []);
  assert.deepStrictEqual(villesPourCP('25300', 'Allemagne'), []);
});

test('encaissement créé à la main : lié à une séance ou libre', () => {
  const d = db.get();
  const pid = repo.savePatient({ nom: 'ENC', prenom: 'Tom' });
  const c = repo.saveConsultation({ patient_id: pid, date: '2026-12-10', methode: 'EMDR' });
  assert.deepStrictEqual(repo.consultationsSansEncaissement(pid).map((x) => x.id), [c]);

  const f1 = repo.createEncaissement({ patient_id: pid, consultation_id: c, date: '2026-12-10', montant: 70, taux_tva: 20, mode: 'Espèces' });
  const r1 = d.prepare('SELECT * FROM factures WHERE id = ?').get(f1);
  assert.strictEqual(r1.statut, 'brouillon');
  assert.strictEqual(r1.total_ttc, 70);
  assert.strictEqual(r1.total_ht, 58.33);
  assert.match(d.prepare('SELECT designation FROM facture_lignes WHERE facture_id = ?').get(f1).designation, /^Séance EMDR du /);
  assert.strictEqual(d.prepare('SELECT tarif FROM consultations WHERE id = ?').get(c).tarif, 70);
  assert.strictEqual(repo.etatReglements(pid).aJour, true);
  assert.deepStrictEqual(repo.consultationsSansEncaissement(pid), []);
  assert.throws(() => repo.createEncaissement({ patient_id: pid, consultation_id: c, date: '2026-12-10', montant: 70 }), /déjà un encaissement/);

  const f2 = repo.createEncaissement({ patient_id: pid, date: '2026-12-12', montant: 30, designation: 'Livret', taux_tva: 0 });
  assert.strictEqual(d.prepare('SELECT consultation_id FROM factures WHERE id = ?').get(f2).consultation_id, null);
  assert.strictEqual(d.prepare('SELECT count(*) n FROM paiements WHERE facture_id = ?').get(f2).n, 0, 'sans mode : non réglé');
  assert.strictEqual(repo.etatReglements(pid).aJour, false);
  assert.throws(() => repo.createEncaissement({ patient_id: pid, date: '2026-12-12', montant: 0 }), /supérieur à zéro/);
  repo.deletePatient(pid);
});

test('mention de franchise de TVA selon la date (CGI puis CIBS)', () => {
  const { mentionTva } = require('../src/main/factures');
  const cgi = 'TVA non applicable, art. 293 B du CGI';
  const cibs = 'TVA non applicable, art. L. 233-3 du CIBS';
  assert.strictEqual(mentionTva(cgi, '2026-12-31'), cgi);
  assert.strictEqual(mentionTva(cgi, '2027-01-01'), cibs);
  assert.strictEqual(mentionTva(cibs, '2026-06-15'), cgi);
  assert.strictEqual(mentionTva(cibs, '2027-03-01'), cibs);
  assert.strictEqual(mentionTva('Exonération de TVA, art. 261-4-1° du CGI', '2027-03-01'), 'Exonération de TVA, art. 261-4-1° du CGI');
});

test('franchise de TVA : réglages et chiffre d\'affaires encaissé de l\'année', () => {
  assert.deepStrictEqual(repo.getFranchise(), { active: false, seuil: 37500, seuil_majore: 41250, plafond_micro: 83600 });
  repo.saveFranchise({ active: true, seuil: '37500', seuil_majore: '', plafond_micro: 83600 });
  assert.strictEqual(repo.getFranchise().seuil_majore, 41250);
  const micro = repo.saveParam('lieux', { nom: 'Cabinet micro', compte_micro: 1, actif: 1 });
  const sas = repo.saveParam('lieux', { nom: 'SAS Suisse', compte_micro: 0, actif: 1 });
  const base = repo.etatFranchise(new Date(2031, 5, 1)).ca;
  const pid = repo.savePatient({ nom: 'CA', prenom: 'Test' });
  repo.createEncaissement({ patient_id: pid, date: '2031-02-01', lieu_id: micro, montant: 1000, mode: 'CB' });
  repo.createEncaissement({ patient_id: pid, date: '2031-02-02', lieu_id: sas, montant: 500, mode: 'CB' });
  repo.createEncaissement({ patient_id: pid, date: '2031-02-03', lieu_id: micro, montant: 70 }); // non réglé
  repo.createEncaissement({ patient_id: pid, date: '2030-12-30', lieu_id: micro, montant: 200, mode: 'CB' });
  const e = repo.etatFranchise(new Date(2031, 5, 1));
  assert.strictEqual(e.annee, 2031);
  assert.strictEqual(e.ca - base, 1000);
  assert.ok(e.caPrecedent >= 200);
  repo.deletePatient(pid);
  repo.saveFranchise({ active: false });
});

test('rangement des PDF : nom réglable et sous-dossiers', () => {
  const factures = require('../src/main/factures');
  const lieu = repo.saveParam('lieux', { nom: 'Cabinet Q', code: 'Q', actif: 1 });
  const pid = repo.savePatient({ nom: 'RANGE', prenom: 'Éva' });
  const fid = repo.createEncaissement({ patient_id: pid, date: '2027-03-05', lieu_id: lieu, montant: 65, mode: 'CB' });
  assert.strictEqual(factures.cheminFacture(fid, null), `brouillon-${fid}-[Q]-(RANGE Éva).pdf`);
  factures.validerFactures([fid]);
  const num = db.get().prepare('SELECT numero FROM factures WHERE id = ?').get(fid).numero.replace('/', '_');
  assert.strictEqual(factures.cheminFacture(fid, '{annee}/{mois} - {nom_mois}\\{cabinet}/{numero} {patient}'), `2027/03 - Mars/Q/${num} RANGE Éva.pdf`);
  assert.strictEqual(factures.cheminFacture(fid, '../{date}:{nom}?'), '20270305RANGE.pdf', 'pas de remontée de dossier ni de caractère interdit');
  assert.strictEqual(factures.cheminFacture(fid, '{inconnu}'), '{inconnu}.pdf');
  repo.deletePatient(pid);
});

test('envoi d\'une facture par mail (serveur SMTP local)', async () => {
  const { SMTPServer } = require('smtp-server');
  const mail = require('../src/main/mail');
  const recus = [];
  const server = new SMTPServer({
    secure: false, authOptional: false, disabledCommands: ['STARTTLS'],
    onAuth: (auth, s, cb) => cb(auth.username === 'moi@exemple.fr' && auth.password === 'secret' ? null : new Error('refusé'), { user: 'moi' }),
    onData: (stream, s, cb) => { let d = ''; stream.on('data', (c) => { d += c; }); stream.on('end', () => { recus.push({ to: s.envelope.rcptTo.map((r) => r.address), d }); cb(); }); },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.server.address().port;
  const c = { ...mail.MAIL_DEFAUT, serveur: '127.0.0.1', port, securise: false, identifiant: 'moi@exemple.fr', mot_de_passe: 'secret', expediteur: 'contact@exemple.fr', nom_expediteur: 'Cabinet', copie: true };
  try {
    const objet = mail.remplir(c.objet, { numero: '20270105/12' });
    assert.strictEqual(objet, 'Votre facture n° 20270105/12');
    await mail.envoyer({ ...c, tls: undefined }, { a: 'patient@exemple.fr', objet, message: 'Bonjour', pieces: [{ filename: 'f.pdf', content: Buffer.from('%PDF-1.4') }] });
    assert.strictEqual(recus.length, 1);
    assert.deepStrictEqual(recus[0].to.sort(), ['contact@exemple.fr', 'patient@exemple.fr']);
    assert.match(recus[0].d, /From: Cabinet <contact@exemple.fr>/);
    assert.match(recus[0].d, /filename=f\.pdf/);
    await assert.rejects(() => mail.envoyer(c, { a: 'pas-une-adresse', objet: 'x', message: 'y' }), /invalide/);
    await assert.rejects(() => mail.envoyer({ ...c, mot_de_passe: '' }, { a: 'a@b.fr', objet: 'x', message: 'y' }), /pas encore réglé/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('préfixe facultatif des numéros de facture', () => {
  const factures = require('../src/main/factures');
  const sans = factures.prochainNumero('2027-02-01');
  repo.setReglage('prefixe_numero', 'A-');
  const avec = factures.prochainNumero('2027-02-01');
  assert.strictEqual(avec, 'A-' + sans);
  const pid = repo.savePatient({ nom: 'PREF' });
  const fid = repo.createEncaissement({ patient_id: pid, date: '2027-02-01', montant: 10, mode: 'CB' });
  factures.validerFactures([fid]);
  assert.strictEqual(db.get().prepare('SELECT numero FROM factures WHERE id = ?').get(fid).numero, avec);
  assert.strictEqual(Number(factures.prochainNumero('2027-02-02').split('/')[1]), Number(avec.split('/')[1]) + 1, 'le compteur continue');
  repo.deletePatient(pid);
  repo.setReglage('prefixe_numero', '');
});
