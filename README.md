# Cabinet

Logiciel de gestion de cabinet pour thérapeutes, installé sur l'ordinateur, sans abonnement ni cloud.

- Patients, consultations (comptes rendus, préconisations, protocoles)
- Paramètres : praticien, lieux de consultation, devises, méthodes, modes de règlement, protocoles
- Base de données locale chiffrée par mot de passe (SQLite + SQLCipher)
- Sauvegardes automatiques chiffrées vers le dossier de votre choix, restauration en un clic
- Import complet des données du logiciel Consult (exports des tables HFSQL au format Excel)

Factures paramétrables et rapports : étape suivante.

## Installer

Chaque modification de la branche `main` construit un installateur Windows. Il se télécharge depuis l'onglet
**Actions** du dépôt, dans le dernier passage réussi, rubrique « Artifacts » : `Cabinet-installateur-windows`.

Les données sont stockées dans `%APPDATA%\Cabinet\cabinet.cabdb`. Sans le mot de passe, ni la base ni les
sauvegardes ne peuvent être ouvertes : conservez-le en lieu sûr.

## Importer les données de Consult

1. Exporter depuis la base HFSQL de Consult les tables Patient, CONSULT, HONORAIRE, Connexe, ACTION,
   PROTOCOLE et PRATICIEN, chacune dans un fichier Excel (toutes les colonnes).
2. Dans Cabinet, menu **Import Consult**, sélectionner tous ces fichiers ainsi que `EXPORTFICHIER.JSON`
   (dossier BDD de Consult).

Les fichiers sont reconnus par leurs colonnes. Consult n'est jamais modifié.

## Développement

```
npm install
npm start          # lancer l'application
npm test           # tests (Node)
npm run dist       # construire l'installateur Windows
```

Après `npm test`, relancer `npx electron-builder install-app-deps` avant `npm start` : le module SQLite doit
être compilé pour Electron.

Organisation :

- `src/main/` : processus principal (base, import, sauvegardes, logique)
- `src/main/schema.js` : migrations de la base (en ajouter, ne jamais modifier une migration publiée)
- `src/renderer/` : interface (HTML, CSS, JavaScript sans framework)
- `test/` : tests avec des données fictives uniquement

## Données des codes postaux

France : La Poste / Etalab (paquet `codes-postaux`, Licence Ouverte). Suisse : GeoNames (CC BY 4.0).
