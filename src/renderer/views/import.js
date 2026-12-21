import { h, safe, toast, put } from '../ui.js';

const LABELS = {
  patients: 'Patients',
  consultations: 'Consultations',
  honoraires: 'Encaissements / factures',
  connexes: 'Destinataires de facture (Connexe)',
  actions: 'Historique (Actions)',
  protocoles: 'Protocoles',
  pratiques: 'Méthodes (Praticien)',
  praticien: 'Fiche praticien (EXPORTFICHIER.JSON)',
};

export async function renderImport(view) {
  const result = h('div');
  const progress = h('p', { class: 'muted' });
  window.cab.import.onProgress((step) => (progress.textContent = `Import en cours : ${step}…`));

  const choose = () => safe(async () => {
    const a = await window.cab.import.choose();
    if (!a) return;
    const vider = h('input', { type: 'checkbox' });
    result.replaceChildren(h('div', { class: 'panel' },
      h('h2', { style: null }, 'Fichiers reconnus'),
      h('ul', {}, Object.entries(a.resume).map(([k, n]) => h('li', {}, `${LABELS[k] || k} : ${n} ligne(s)`))),
      a.ignored.length ? h('p', { class: 'muted' }, `Ignorés : ${a.ignored.join(', ')}`) : null,
      a.resume.patients ? null : h('p', { class: 'error' }, "L'export de la table Patient manque : il est indispensable."),
      a.baseVide ? null : h('div', { class: 'field check' }, h('label', {}, vider,
        'Vider les patients, consultations et factures actuels avant d\'importer (une sauvegarde est faite avant)')),
      h('div', { class: 'toolbar', style: null },
        h('button', {
          class: 'primary',
          disabled: !a.resume.patients,
          onclick: (e) => safe(async () => {
            if (!a.baseVide && !vider.checked) throw new Error('La base contient déjà des données : cochez la case pour la vider avant import.');
            e.target.disabled = true;
            const r = await window.cab.import.run({ vider: vider.checked });
            progress.textContent = '';
            result.replaceChildren(h('div', { class: 'panel' },
              h('h2', { style: null }, 'Import terminé'),
              h('ul', {},
                h('li', {}, `${r.importes.patients} patients`),
                h('li', {}, `${r.importes.consultations} consultations`),
                h('li', {}, `${r.importes.factures} factures et encaissements`),
                h('li', {}, `${r.importes.lieux} lieux (à renommer dans Paramètres > Lieux)`)),
              r.avertissements.length ? [h('h2', {}, 'À vérifier'), h('ul', {}, r.avertissements.map((x) => h('li', {}, x)))] : null,
              h('button', { onclick: () => (location.hash = '#/patients') }, 'Voir les patients')));
            toast('Import terminé');
          }),
        }, 'Importer'))));
  });

  put(view, 
    h('h1', {}, 'Import depuis Consult'),
    h('div', { class: 'panel' },
      h('p', {}, 'Sélectionnez en une fois les exports Excel des tables Consult (Patient, CONSULT, HONORAIRE, Connexe, ACTION, PROTOCOLE, PRATICIEN) et le fichier EXPORTFICHIER.JSON du dossier BDD.'),
      h('p', { class: 'muted' }, 'Les fichiers sont reconnus par leurs colonnes, leur nom importe peu. Rien n\'est modifié dans Consult.'),
      h('button', { class: 'primary', onclick: choose }, 'Choisir les fichiers…')),
    progress,
    result,
  );
}
