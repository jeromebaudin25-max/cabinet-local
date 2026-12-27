'use strict';
// Migrations de la base. Chaque entrée fait passer user_version de n à n+1.
// Ne jamais modifier une migration déjà publiée : en ajouter une nouvelle.

const MIGRATIONS = [
  `
  CREATE TABLE reglages (
    cle    TEXT PRIMARY KEY,
    valeur TEXT
  );

  CREATE TABLE praticien (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    titre            TEXT,
    nom              TEXT,
    prenom           TEXT,
    nom_cabinet      TEXT,
    specialite       TEXT,
    adresse1         TEXT,
    adresse2         TEXT,
    cp               TEXT,
    ville            TEXT,
    telephone        TEXT,
    email            TEXT,
    site             TEXT,
    siret            TEXT,
    tva_intra        TEXT,
    adeli            TEXT,
    logo             BLOB,
    signature        BLOB
  );
  INSERT INTO praticien (id) VALUES (1);

  CREATE TABLE devises (
    id         INTEGER PRIMARY KEY,
    code       TEXT NOT NULL UNIQUE,
    symbole    TEXT NOT NULL,
    libelle    TEXT,
    decimales  INTEGER NOT NULL DEFAULT 2,
    par_defaut INTEGER NOT NULL DEFAULT 0,
    actif      INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO devises (code, symbole, libelle, par_defaut) VALUES ('EUR', '€', 'Euro', 1);
  INSERT INTO devises (code, symbole, libelle) VALUES ('CHF', 'CHF', 'Franc suisse');

  CREATE TABLE lieux (
    id         INTEGER PRIMARY KEY,
    code       TEXT,
    nom        TEXT NOT NULL,
    adresse1   TEXT,
    adresse2   TEXT,
    cp         TEXT,
    ville      TEXT,
    pays       TEXT,
    devise_id  INTEGER REFERENCES devises(id),
    taux_tva   REAL,
    tarif      REAL,
    actif      INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE methodes (
    id      INTEGER PRIMARY KEY,
    libelle TEXT NOT NULL UNIQUE,
    actif   INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE modes_reglement (
    id      INTEGER PRIMARY KEY,
    libelle TEXT NOT NULL UNIQUE,
    actif   INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO modes_reglement (libelle) VALUES
    ('CB'), ('Chèque'), ('Espèces'), ('Virement'), ('Acte gratuit');

  CREATE TABLE protocoles (
    id         INTEGER PRIMARY KEY,
    legacy_id  INTEGER,
    nom        TEXT NOT NULL,
    texte      TEXT,
    methode    TEXT
  );

  CREATE TABLE patients (
    id                  INTEGER PRIMARY KEY,
    legacy_id           INTEGER UNIQUE,
    titre               TEXT,
    nom                 TEXT NOT NULL,
    prenom              TEXT,
    nom_naissance       TEXT,
    date_naissance      TEXT,
    adresse1            TEXT,
    adresse2            TEXT,
    cp                  TEXT,
    ville               TEXT,
    pays                TEXT,
    telephone           TEXT,
    mobile              TEXT,
    email               TEXT,
    profession          TEXT,
    situation_familiale TEXT,
    nb_enfants          INTEGER,
    mineur              INTEGER NOT NULL DEFAULT 0,
    responsable_nom     TEXT,
    responsable_lien    TEXT,
    medecin_nom         TEXT,
    medecin_specialite  TEXT,
    medecin_adresse     TEXT,
    medecin_email       TEXT,
    medecin_telephone   TEXT,
    motif               TEXT,
    notes               TEXT,
    payeur_nom          TEXT,
    payeur_adresse1     TEXT,
    payeur_adresse2     TEXT,
    payeur_cp           TEXT,
    payeur_ville        TEXT,
    consentement_rgpd   INTEGER NOT NULL DEFAULT 0,
    lieu_id             INTEGER REFERENCES lieux(id),
    cree_le             TEXT NOT NULL DEFAULT (date('now')),
    modifie_le          TEXT
  );
  CREATE INDEX patients_nom ON patients(nom, prenom);

  CREATE TABLE consultations (
    id                INTEGER PRIMARY KEY,
    legacy_id         INTEGER UNIQUE,
    patient_id        INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    date              TEXT NOT NULL,
    duree_minutes     INTEGER,
    lieu_id           INTEGER REFERENCES lieux(id),
    methode           TEXT,
    protocole         TEXT,
    problematique     TEXT,
    compte_rendu      TEXT,
    preconisations    TEXT,
    memo              TEXT,
    tarif             REAL,
    devise_code       TEXT,
    legacy_honoraire_id INTEGER,
    cree_le           TEXT NOT NULL DEFAULT (datetime('now')),
    modifie_le        TEXT
  );
  CREATE INDEX consultations_patient ON consultations(patient_id, date);
  CREATE INDEX consultations_date ON consultations(date);

  -- Factures : une facture validée n'est plus modifiable (correction par avoir).
  CREATE TABLE factures (
    id               INTEGER PRIMARY KEY,
    legacy_id        INTEGER UNIQUE,
    numero           TEXT UNIQUE,
    date             TEXT NOT NULL,
    patient_id       INTEGER REFERENCES patients(id),
    consultation_id  INTEGER REFERENCES consultations(id),
    lieu_id          INTEGER REFERENCES lieux(id),
    destinataire_nom TEXT,
    destinataire_adresse1 TEXT,
    destinataire_adresse2 TEXT,
    destinataire_cp  TEXT,
    destinataire_ville TEXT,
    devise_code      TEXT NOT NULL DEFAULT 'EUR',
    total_ht         REAL NOT NULL DEFAULT 0,
    total_taxe       REAL NOT NULL DEFAULT 0,
    total_ttc        REAL NOT NULL DEFAULT 0,
    statut           TEXT NOT NULL DEFAULT 'brouillon', -- brouillon | validee | avoir
    avoir_de         INTEGER REFERENCES factures(id),
    cree_le          TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX factures_patient ON factures(patient_id);
  CREATE INDEX factures_date ON factures(date);

  CREATE TABLE facture_lignes (
    id          INTEGER PRIMARY KEY,
    facture_id  INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
    ordre       INTEGER NOT NULL DEFAULT 0,
    designation TEXT NOT NULL,
    quantite    REAL NOT NULL DEFAULT 1,
    prix_ht     REAL NOT NULL DEFAULT 0,
    taux_taxe   REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE paiements (
    id          INTEGER PRIMARY KEY,
    facture_id  INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
    date        TEXT,
    montant     REAL NOT NULL,
    devise_code TEXT NOT NULL DEFAULT 'EUR',
    mode        TEXT,
    num_cheque  TEXT,
    banque      TEXT,
    titulaire   TEXT
  );

  CREATE TABLE journal (
    id         INTEGER PRIMARY KEY,
    patient_id INTEGER REFERENCES patients(id) ON DELETE CASCADE,
    date       TEXT NOT NULL,
    intitule   TEXT NOT NULL
  );
  CREATE INDEX journal_patient ON journal(patient_id, date);
  `,
  // 2 : modèles de facture (un par lieu possible, par exemple pour une société)
  `
  CREATE TABLE modeles_facture (
    id                 INTEGER PRIMARY KEY,
    nom                TEXT NOT NULL,
    titre              TEXT NOT NULL DEFAULT 'FACTURE',
    emetteur_nom       TEXT,
    emetteur_sous_titre TEXT,
    adresse1           TEXT,
    adresse2           TEXT,
    cp                 TEXT,
    ville              TEXT,
    telephone          TEXT,
    email              TEXT,
    site               TEXT,
    siret              TEXT,
    tva_intra          TEXT,
    lignes_entete      TEXT,  -- lignes libres ajoutées sous l'en-tête
    mention_tva        TEXT,  -- ex. « TVA non applicable, art. L. 233-3 du CIBS » (293 B du CGI avant 2027)
    mentions_pied      TEXT,  -- pénalités de retard, etc.
    ligne_bas          TEXT,  -- dernière ligne (n° TVA, SIRET…), générée si vide
    ville_signature    TEXT,
    signataire         TEXT,
    afficher_concerne  INTEGER NOT NULL DEFAULT 1,
    afficher_reglement INTEGER NOT NULL DEFAULT 1,
    afficher_signature INTEGER NOT NULL DEFAULT 1,
    afficher_tva_recuperable INTEGER NOT NULL DEFAULT 1,
    logo               BLOB,
    signature          BLOB,
    par_defaut         INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE lieux ADD COLUMN modele_id INTEGER REFERENCES modeles_facture(id);
  `,
  // 3 : le chiffre d'affaires d'un lieu compte-t-il pour la micro-entreprise ? (non pour un lieu facturé par une société)
  `
  ALTER TABLE lieux ADD COLUMN compte_micro INTEGER NOT NULL DEFAULT 1;
  `,
];

module.exports = { MIGRATIONS };
