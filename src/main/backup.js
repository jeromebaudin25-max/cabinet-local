'use strict';
// Sauvegardes : copie chiffrée de la base (VACUUM INTO garde le chiffrement),
// rotation des anciennes copies, restauration après vérification du mot de passe.
const fs = require('fs');
const path = require('path');
const db = require('./db');

const PREFIX = 'cabinet-sauvegarde-';
const EXT = '.cabdb';

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function listBackups(folder) {
  if (!folder || !fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith(EXT))
    .map((f) => {
      const full = path.join(folder, f);
      const st = fs.statSync(full);
      return { file: full, name: f, size: st.size, date: st.mtime.toISOString() };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Crée une sauvegarde dans le dossier et ne garde que les `keep` plus récentes. */
function createBackup(folder, keep = 10) {
  if (!folder) throw new Error('Aucun dossier de sauvegarde choisi.');
  fs.mkdirSync(folder, { recursive: true });
  const target = path.join(folder, `${PREFIX}${stamp()}${EXT}`);
  db.get().exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const all = listBackups(folder);
  for (const old of all.slice(Math.max(1, keep))) {
    try { fs.unlinkSync(old.file); } catch (e) { /* tant pis */ }
  }
  return target;
}

/** Une sauvegarde est due si la dernière date de plus de `days` jours. */
function isDue(lastIso, days) {
  if (!days) return false;
  if (!lastIso) return true;
  return Date.now() - new Date(lastIso).getTime() >= days * 24 * 3600 * 1000 - 60 * 1000;
}

/**
 * Sauvegarde programmée chaque jour à l'heure `heure` ("22:00") : due si
 * l'heure est passée aujourd'hui et qu'aucune sauvegarde n'a été faite depuis.
 */
function isScheduledDue(lastIso, heure, now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(heure || ''));
  if (!m) return false;
  const seuil = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]));
  if (now < seuil) return false;
  return !lastIso || new Date(lastIso) < seuil;
}

/**
 * Restaure `source` à la place de la base `dbFile`. La base actuelle est
 * d'abord mise de côté. Le mot de passe doit ouvrir la sauvegarde.
 */
function restore(source, dbFile, password) {
  if (!db.check(source, password)) {
    throw new Error('Cette sauvegarde ne s\'ouvre pas avec ce mot de passe.');
  }
  db.close();
  if (fs.existsSync(dbFile)) {
    fs.copyFileSync(dbFile, `${dbFile}.avant-restauration-${stamp()}`);
  }
  fs.copyFileSync(source, dbFile);
  db.open(dbFile, password);
}

module.exports = { createBackup, listBackups, isDue, isScheduledDue, restore, EXT };
