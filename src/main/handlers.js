'use strict';
// Toute la logique appelée par l'interface, sans dépendance à Electron.
// `ui` fournit les boîtes de dialogue (choix de fichiers, dossiers) et l'envoi
// d'événements à la fenêtre ; main.js les branche sur Electron.
const fs = require('fs');
const path = require('path');
const db = require('./db');
const repo = require('./repo');
const backup = require('./backup');
const { villesPourCP } = require('./codesPostaux');
const importConsult = require('./importConsult');
const factures = require('./factures');
const mail = require('./mail');
const format = require('./format');
const os = require('os');

function createHandlers({ dataDir, version, ui }) {
  const dbFile = path.join(dataDir, 'cabinet.cabdb');
  let currentPassword = null;
  let pendingImport = null;

  function backupConf() {
    return {
      dossier: repo.getReglage('sauvegarde_dossier', null),
      frequence_jours: repo.getReglage('sauvegarde_frequence_jours', 1),
      conserver: repo.getReglage('sauvegarde_conserver', 10),
      derniere: repo.getReglage('sauvegarde_derniere', null),
      heure: repo.getReglage('sauvegarde_heure', '22:00'),
    };
  }

  function impressionConf() {
    const c = repo.getReglage('impression', {}) || {};
    return {
      dossier: c.dossier || repo.getReglage('export_factures_dossier', null),
      modele_nom: c.modele_nom || factures.MODELE_NOM_DEFAUT,
      demander: !!c.demander,
    };
  }

  /** Dossier des PDF : celui des paramètres, ou demandé (et retenu) s'il n'y en a pas. */
  async function dossierImpression() {
    const conf = impressionConf();
    if (conf.dossier && !conf.demander && fs.existsSync(conf.dossier)) return conf.dossier;
    const d = await ui.chooseFolder('Dossier où enregistrer les factures', conf.dossier);
    if (d) repo.setReglage('impression', { ...conf, dossier: conf.demander ? conf.dossier || d : d });
    return d;
  }

  async function ecrirePdf(dossier, relatif, ids) {
    const file = path.join(dossier, ...relatif.split('/'));
    if (!path.resolve(file).startsWith(path.resolve(dossier))) throw new Error('Nom de fichier invalide.');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await ui.renderPdf(factures.documentHtml(ids)));
    return file;
  }

  function mailConf() {
    return { ...mail.MAIL_DEFAUT, ...(repo.getReglage('mail', {}) || {}) };
  }

  /** Valeurs utilisables dans l'objet et le message du mail. */
  function valeursMail(id) {
    const f = factures.getFactureComplete(id);
    const p = f.patient_id ? repo.getPatient(f.patient_id) : null;
    const praticien = repo.getPraticien() || {};
    return {
      f, p,
      v: {
        numero: f.numero || '', date: format.dateCourte(f.date),
        montant: format.montant(f.total_ttc, f.devise_code),
        prenom: (p && p.prenom) || '', nom: (p && p.nom) || '',
        signature: [praticien.prenom, praticien.nom].filter(Boolean).join(' ') || praticien.nom_cabinet || '',
      },
    };
  }

  const API = {
    listPatients: repo.listPatients,
    getPatient: repo.getPatient,
    savePatient: repo.savePatient,
    deletePatient: repo.deletePatient,
    villesPourCP,
    liensPatient: repo.liensPatient,
    listConsultations: repo.listConsultations,
    getConsultation: repo.getConsultation,
    saveConsultation: repo.saveConsultation,
    deleteConsultation: repo.deleteConsultation,
    deleteFacture: repo.deleteFacture,
    consultationsSansEncaissement: repo.consultationsSansEncaissement,
    createEncaissement: repo.createEncaissement,
    getFranchise: repo.getFranchise,
    saveFranchise: repo.saveFranchise,
    etatFranchise: () => repo.etatFranchise(),
    getReglementConsultation: repo.getReglementConsultation,
    etatReglements: repo.etatReglements,
    historiquePatient: repo.historiquePatient,
    listFacturesPatient: repo.listFacturesPatient,
    listJournalPatient: repo.listJournalPatient,
    listParam: repo.listParam,
    saveParam: repo.saveParam,
    deleteParam: repo.deleteParam,
    getPraticien: repo.getPraticien,
    savePraticien: repo.savePraticien,
    getReglage: repo.getReglage,
    setReglage: repo.setReglage,
    stats: repo.stats,
    listFactures: factures.listFactures,
    listModeles: factures.listModeles,
    saveModele: factures.saveModele,
    deleteModele: factures.deleteModele,
    validerFactures: factures.validerFactures,
  };

  const handlers = {
    'app:state': () => ({ dbExists: fs.existsSync(dbFile), open: db.isOpen(), version }),

    'app:create': (password) => {
      if (fs.existsSync(dbFile)) throw new Error('Une base existe déjà.');
      if (!password || String(password).length < 8) throw new Error('Le mot de passe doit faire au moins 8 caractères.');
      fs.mkdirSync(dataDir, { recursive: true });
      db.open(dbFile, password);
      currentPassword = password;
      return true;
    },

    'app:unlock': (password) => {
      db.open(dbFile, password);
      currentPassword = password;
      return true;
    },

    'app:changePassword': (oldPassword, newPassword) => {
      if (oldPassword !== currentPassword) throw new Error('Mot de passe actuel incorrect.');
      if (!newPassword || String(newPassword).length < 8) throw new Error('Le nouveau mot de passe doit faire au moins 8 caractères.');
      db.changePassword(newPassword);
      currentPassword = newPassword;
      return true;
    },

    api: (name, ...args) => {
      if (!Object.prototype.hasOwnProperty.call(API, name)) throw new Error(`Fonction inconnue : ${name}`);
      if (!db.isOpen()) throw new Error('Base verrouillée.');
      return API[name](...args);
    },

    'backup:conf': () => ({ ...backupConf(), liste: backup.listBackups(backupConf().dossier) }),

    'backup:chooseFolder': async () => {
      const folder = await ui.chooseFolder('Dossier de sauvegarde (clé USB, disque externe…)');
      if (!folder) return null;
      repo.setReglage('sauvegarde_dossier', folder);
      return folder;
    },

    'backup:setConf': (conf) => {
      if (conf.frequence_jours != null) repo.setReglage('sauvegarde_frequence_jours', Number(conf.frequence_jours));
      if (conf.heure !== undefined) repo.setReglage('sauvegarde_heure', conf.heure || '');
      if (conf.conserver != null) repo.setReglage('sauvegarde_conserver', Math.max(1, Number(conf.conserver)));
      return true;
    },

    'backup:now': () => {
      const file = backup.createBackup(backupConf().dossier, backupConf().conserver);
      repo.setReglage('sauvegarde_derniere', new Date().toISOString());
      return file;
    },

    'backup:restore': async (password) => {
      const file = await ui.chooseFile('Choisir la sauvegarde à restaurer', backupConf().dossier,
        [{ name: 'Sauvegardes Cabinet', extensions: [backup.EXT.slice(1)] }]);
      if (!file) return false;
      const pwd = password || currentPassword;
      backup.restore(file, dbFile, pwd);
      currentPassword = pwd;
      return true;
    },

    'backup:openFolder': () => {
      const d = backupConf().dossier;
      if (d) ui.openPath(d);
    },

    'import:choose': async () => {
      const files = await ui.chooseFiles('Choisir les exports Consult (.xlsx) et EXPORTFICHIER.JSON',
        [{ name: 'Exports Consult', extensions: ['xlsx', 'json'] }]);
      if (!files || !files.length) return null;
      const a = await importConsult.analyse(files);
      pendingImport = files;
      return { resume: a.resume, ignored: a.ignored, baseVide: importConsult.isEmpty() };
    },

    'import:run': async ({ vider } = {}) => {
      if (!pendingImport) throw new Error('Aucun fichier choisi.');
      const conf = backupConf();
      if (conf.dossier && !importConsult.isEmpty()) backup.createBackup(conf.dossier, conf.conserver);
      if (vider) importConsult.viderDonnees();
      const report = await importConsult.importer(pendingImport, (step) => ui.send('import:progress', step));
      pendingImport = null;
      return report;
    },

    // Édition des factures en PDF : un seul fichier ou un fichier par facture.
    'impression:conf': () => ({ ...impressionConf(), prefixe: repo.getReglage('prefixe_numero', ''), prochain: factures.prochainNumero(new Date().toISOString().slice(0, 10)), etiquettes: factures.ETIQUETTES, defaut: factures.MODELE_NOM_DEFAUT }),
    'impression:setPrefixe': (p) => {
      repo.setReglage('prefixe_numero', String(p || '').replace(/[\/\\]/g, '').trim());
      return factures.prochainNumero(new Date().toISOString().slice(0, 10));
    },
    'impression:setConf': (conf) => {
      const cur = impressionConf();
      repo.setReglage('impression', {
        dossier: conf.dossier !== undefined ? conf.dossier || null : cur.dossier,
        modele_nom: conf.modele_nom !== undefined ? String(conf.modele_nom || '').trim() || factures.MODELE_NOM_DEFAUT : cur.modele_nom,
        demander: conf.demander !== undefined ? !!conf.demander : cur.demander,
      });
      return impressionConf();
    },
    'impression:chooseDossier': async () => {
      const d = await ui.chooseFolder('Dossier des factures en PDF', impressionConf().dossier);
      if (!d) return null;
      const cur = impressionConf();
      repo.setReglage('impression', { ...cur, dossier: d });
      return d;
    },
    'impression:apercu': (modele) => {
      const id = factures.exempleId();
      return id ? factures.cheminFacture(id, modele) : null;
    },

    'factures:export': async ({ ids, mode = 'un', valider = true, nomFichier = null } = {}) => {
      if (!ids || !ids.length) throw new Error('Aucune facture sélectionnée.');
      const dossier = await dossierImpression();
      if (!dossier) return null;
      const validees = valider ? factures.validerFactures(ids) : 0;
      const fichiers = [];
      if (mode === 'separes') {
        for (const id of ids) fichiers.push(await ecrirePdf(dossier, factures.cheminFacture(id, impressionConf().modele_nom), [id]));
      } else {
        const nom = (nomFichier || `Factures-${new Date().toISOString().slice(0, 10)}`).replace(/[<>:"/\\|?*]/g, '') + '.pdf';
        fichiers.push(await ecrirePdf(dossier, nom, ids));
      }
      return { dossier, fichiers, validees };
    },

    /** Enregistre une facture dans le dossier des PDF (numérotée si besoin), puis l'ouvre. */
    'factures:enregistrer': async (id, { ouvrir = true } = {}) => {
      const dossier = await dossierImpression();
      if (!dossier) return null;
      factures.validerFactures([id]);
      const file = await ecrirePdf(dossier, factures.cheminFacture(id, impressionConf().modele_nom), [id]);
      if (ouvrir) ui.openPath(file);
      return file;
    },

    'mail:conf': () => ({ ...mailConf(), mot_de_passe: mailConf().mot_de_passe ? '********' : '' }),
    'mail:setConf': (conf) => {
      const cur = mailConf();
      const next = { ...cur };
      for (const k of Object.keys(mail.MAIL_DEFAUT)) if (conf[k] !== undefined) next[k] = conf[k];
      if (conf.mot_de_passe === '********') next.mot_de_passe = cur.mot_de_passe;
      next.port = Number(next.port) || 465;
      next.securise = !!next.securise;
      next.copie = !!next.copie;
      repo.setReglage('mail', next);
      return true;
    },
    'mail:tester': async (a) => {
      const c = mailConf();
      await mail.envoyer(c, { a: a || c.expediteur || c.identifiant, objet: 'Test du logiciel Cabinet', message: "Ce message confirme que l'envoi des factures par mail fonctionne." });
      return true;
    },
    /** Brouillon de mail pour une facture : destinataire, objet et message proposés. */
    'mail:brouillon': (id) => {
      const c = mailConf();
      const { f, p, v } = valeursMail(id);
      if (!f.numero) v.numero = '{numero}'; // rempli à l'envoi, après numérotation
      return { a: (p && p.email) || '', objet: mail.remplir(c.objet, v), message: mail.remplir(c.message, v), regle: !!(c.identifiant && c.mot_de_passe) };
    },
    /** Numérote la facture si besoin, l'enregistre en PDF dans le dossier des factures et l'envoie. */
    'factures:envoyer': async (id, { a, objet, message }) => {
      const c = mailConf();
      mail.transport(c);
      factures.validerFactures([id]);
      const relatif = factures.cheminFacture(id, impressionConf().modele_nom);
      const pdf = await ui.renderPdf(factures.documentHtml([id]));
      const dossier = impressionConf().dossier;
      if (dossier && fs.existsSync(dossier)) {
        const file = path.join(dossier, ...relatif.split('/'));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, pdf);
      }
      const { v } = valeursMail(id);
      const r = await mail.envoyer(c, { a, objet: mail.remplir(objet, v), message: mail.remplir(message, v), pieces: [{ filename: relatif.split('/').pop(), content: pdf }] });
      const f = factures.getFactureComplete(id);
      if (f.patient_id) repo.ajouterJournal(f.patient_id, `Facture ${f.numero} envoyée par mail à ${a.trim()}`);
      return r;
    },

    'factures:ouvrir': async (id) => {
      const file = path.join(os.tmpdir(), `cabinet-${factures.nomFichier(id)}`);
      fs.writeFileSync(file, await ui.renderPdf(factures.documentHtml([id])));
      ui.openPath(file);
      return file;
    },

    'factures:openFolder': (dossier) => {
      if (dossier) ui.openPath(dossier);
    },

    'file:chooseImage': async () => {
      const file = await ui.chooseFile('Choisir une image', null, [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }]);
      if (!file) return null;
      const buf = fs.readFileSync(file);
      if (buf.length > 2 * 1024 * 1024) throw new Error('Image trop lourde (2 Mo maximum).');
      return buf.toString('base64');
    },
  };

  /** Sauvegarde automatique à la fermeture, si elle est due. Renvoie une erreur éventuelle. */
  function backupOnClose() {
    if (!db.isOpen()) return null;
    const conf = backupConf();
    if (!conf.dossier || !backup.isDue(conf.derniere, conf.frequence_jours)) return null;
    try {
      backup.createBackup(conf.dossier, conf.conserver);
      repo.setReglage('sauvegarde_derniere', new Date().toISOString());
      return null;
    } catch (e) {
      return e;
    }
  }

  /** Sauvegarde programmée (appelée chaque minute) : faite une fois par jour à l'heure choisie. */
  function backupScheduled(now = new Date()) {
    if (!db.isOpen()) return null;
    const conf = backupConf();
    if (!conf.dossier || !backup.isScheduledDue(conf.derniere, conf.heure, now)) return null;
    try {
      const file = backup.createBackup(conf.dossier, conf.conserver);
      repo.setReglage('sauvegarde_derniere', now.toISOString());
      ui.send('backup:done', { ok: true, file });
      return null;
    } catch (e) {
      ui.send('backup:done', { ok: false, message: e.message });
      return e;
    }
  }

  return { handlers, backupOnClose, backupScheduled, close: () => db.close() };
}

module.exports = { createHandlers };
