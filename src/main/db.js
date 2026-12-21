'use strict';
// Accès à la base locale chiffrée (SQLite + SQLCipher).
const Database = require('better-sqlite3-multiple-ciphers');
const fs = require('fs');
const { MIGRATIONS } = require('./schema');

let db = null;

function applyKey(conn, password) {
  conn.pragma("cipher='sqlcipher'");
  conn.pragma(`key='${String(password).replace(/'/g, "''")}'`);
}

/** Ouvre (ou crée) la base. Lève une erreur si le mot de passe est faux. */
function open(file, password) {
  const exists = fs.existsSync(file);
  const conn = new Database(file);
  applyKey(conn, password);
  try {
    conn.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (e) {
    conn.close();
    const err = new Error('Mot de passe incorrect ou fichier illisible.');
    err.code = 'BAD_PASSWORD';
    throw err;
  }
  conn.pragma('foreign_keys = ON');
  conn.pragma('journal_mode = DELETE');
  migrate(conn);
  db = conn;
  return { created: !exists };
}

/** Vérifie qu'un fichier de base s'ouvre avec ce mot de passe, sans le garder ouvert. */
function check(file, password) {
  const conn = new Database(file, { readonly: true, fileMustExist: true });
  try {
    applyKey(conn, password);
    conn.prepare('SELECT count(*) FROM sqlite_master').get();
    return true;
  } catch (e) {
    return false;
  } finally {
    conn.close();
  }
}

function migrate(conn) {
  const version = conn.pragma('user_version', { simple: true });
  for (let v = version; v < MIGRATIONS.length; v++) {
    conn.transaction(() => {
      conn.exec(MIGRATIONS[v]);
      conn.pragma(`user_version = ${v + 1}`);
    })();
  }
}

function changePassword(newPassword) {
  get().pragma(`rekey='${String(newPassword).replace(/'/g, "''")}'`);
}

function get() {
  if (!db) throw new Error('Base non ouverte');
  return db;
}

function close() {
  if (db) {
    db.close();
    db = null;
  }
}

function isOpen() {
  return !!db;
}

module.exports = { open, check, close, get, isOpen, changePassword };
