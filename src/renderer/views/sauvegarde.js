import { h, safe, toast, refresh, put } from '../ui.js';

const FREQUENCES = [[0, 'Jamais (manuelle uniquement)'], [1, 'Chaque jour'], [3, 'Tous les 3 jours'], [7, 'Chaque semaine'], [14, 'Toutes les 2 semaines'], [30, 'Chaque mois']];

function frDateTime(iso) {
  if (!iso) return 'jamais';
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

export async function renderSauvegarde(view) {
  const conf = await window.cab.backup.conf();
  const freq = h('select', {}, FREQUENCES.map(([v, l]) => h('option', { value: String(v) }, l)));
  freq.value = String(conf.frequence_jours ?? 1);
  const heure = h('input', { type: 'time', value: conf.heure || '' });
  const restorePwd = h('input', { type: 'password' });
  const keep = h('input', { type: 'number', min: '1', value: String(conf.conserver ?? 10) });
  const saveConf = () => safe(async () => {
    await window.cab.backup.setConf({ frequence_jours: Number(freq.value), conserver: Number(keep.value), heure: heure.value });
    toast('Réglages enregistrés');
  });
  freq.addEventListener('change', saveConf);
  keep.addEventListener('change', saveConf);
  heure.addEventListener('change', saveConf);

  put(view, 
    h('h1', {}, 'Sauvegarde'),
    h('div', { class: 'panel' },
      h('p', {}, 'Dossier de sauvegarde : ', h('strong', {}, conf.dossier || 'aucun dossier choisi')),
      h('p', { class: 'muted' }, 'Choisissez de préférence une clé USB, un disque externe ou un dossier synchronisé. Les sauvegardes restent chiffrées avec votre mot de passe.'),
      h('div', { class: 'toolbar' },
        h('button', { onclick: () => safe(async () => { if (await window.cab.backup.chooseFolder()) refresh(); }) }, 'Choisir le dossier…'),
        conf.dossier ? h('button', { onclick: () => window.cab.backup.openFolder() }, 'Ouvrir le dossier') : null),
      h('div', { class: 'grid' },
        h('div', { class: 'field' }, h('label', {}, 'Sauvegarde automatique à la fermeture'), freq),
        h('div', { class: 'field' }, h('label', {}, 'Sauvegarde chaque jour à (si le logiciel est ouvert, vide = jamais)'), heure),
        h('div', { class: 'field' }, h('label', {}, 'Nombre de sauvegardes conservées'), keep)),
      h('p', { class: 'muted' }, `Dernière sauvegarde : ${frDateTime(conf.derniere)}`),
      h('button', {
        class: 'primary',
        disabled: !conf.dossier,
        onclick: () => safe(async () => {
          await window.cab.backup.now();
          toast('Sauvegarde effectuée');
          refresh();
        }),
      }, 'Sauvegarder maintenant')),
    h('h2', {}, 'Sauvegardes présentes'),
    conf.liste.length
      ? h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Fichier'), h('th', {}, 'Date'), h('th', { class: 'num' }, 'Taille'))),
          h('tbody', {}, conf.liste.map((b) => h('tr', {},
            h('td', {}, b.name), h('td', {}, frDateTime(b.date)), h('td', { class: 'num' }, `${(b.size / 1024 / 1024).toFixed(1)} Mo`))))))
      : h('p', { class: 'muted' }, 'Aucune sauvegarde dans ce dossier.'),
    h('h2', {}, 'Restaurer'),
    h('div', { class: 'panel' },
      h('p', { class: 'muted' }, 'Remplace vos données actuelles par une sauvegarde. Une copie des données actuelles est gardée à côté, par sécurité.'),
      h('div', { class: 'grid' }, h('div', { class: 'field' },
        h('label', {}, 'Mot de passe de la sauvegarde (vide = mot de passe actuel)'), restorePwd)),
      h('div', { class: 'toolbar', style: null }, h('button', {
        onclick: () => safe(async () => {
          if (!confirm('Remplacer vos données actuelles par une sauvegarde ?')) return;
          if (await window.cab.backup.restore(restorePwd.value || null)) {
            toast('Sauvegarde restaurée');
            location.hash = '#/patients';
          }
        }),
      }, 'Restaurer une sauvegarde…'))),
  );
}
