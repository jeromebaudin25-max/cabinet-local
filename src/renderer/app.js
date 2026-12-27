import { h, safe, toast, api, jaugeFranchise } from './ui.js';
import { renderPatients, renderPatient } from './views/patients.js';
import { renderConsultations } from './views/consultations.js';
import { renderSeance } from './views/seance.js';
import { renderFactures } from './views/factures.js';
import { renderParametres } from './views/parametres.js';
import { renderSauvegarde } from './views/sauvegarde.js';
import { renderImport } from './views/import.js';

const view = document.getElementById('view');

const routes = [
  [/^#\/patients\/(new|\d+)(?:\/(\w+))?$/, (m) => renderPatient(view, m[1] === 'new' ? null : Number(m[1]), m[2])],
  [/^#\/seance\/(\d+)\/(new|\d+)$/, (m) => renderSeance(view, Number(m[1]), m[2] === 'new' ? null : Number(m[2]))],
  [/^#\/patients$/, () => renderPatients(view)],
  [/^#\/consultations$/, () => renderConsultations(view)],
  [/^#\/factures$/, () => renderFactures(view)],
  [/^#\/parametres(?:\/(\w+))?$/, (m) => renderParametres(view, m[1])],
  [/^#\/sauvegarde$/, () => renderSauvegarde(view)],
  [/^#\/import$/, () => renderImport(view)],
];

/** Jauge de la franchise de TVA dans le menu (si activée dans les paramètres). */
async function majJaugeMenu() {
  const box = document.getElementById('jauge-menu');
  try {
    const e = await api('etatFranchise');
    box.replaceChildren(...(e.active ? [jaugeFranchise(e, true)] : []));
  } catch {
    box.replaceChildren();
  }
}

async function route() {
  const hash = location.hash || '#/patients';
  majJaugeMenu();
  for (const a of document.querySelectorAll('[data-nav]')) {
    a.classList.toggle('active', hash.startsWith('#/' + a.dataset.nav) || (a.dataset.nav === 'patients' && hash.startsWith('#/seance')));
  }
  for (const [re, fn] of routes) {
    const m = re.exec(hash);
    if (m) {
      view.className = 'view';
      view.replaceChildren();
      await safe(() => fn(m));
      return;
    }
  }
  location.hash = '#/patients';
}

function showApp(version) {
  document.getElementById('lock').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  document.getElementById('version').textContent = version ? `Version ${version}` : '';
  window.addEventListener('hashchange', route);
  window.cab.backup.onDone((r) => (r.ok ? toast('Sauvegarde automatique effectuée') : toast(`Sauvegarde automatique échouée : ${r.message}`)));
  route();
}

async function start() {
  const st = await window.cab.state();
  if (st.open) return showApp(st.version);
  const lock = document.getElementById('lock');
  lock.classList.remove('hidden');
  const pwd = h('input', { type: 'password', autofocus: true });
  const pwd2 = h('input', { type: 'password' });
  const err = h('div', { class: 'error' });
  const creating = !st.dbExists;

  const submit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    try {
      if (creating) {
        if (pwd.value !== pwd2.value) throw new Error('Les deux mots de passe ne sont pas identiques.');
        await window.cab.create(pwd.value);
      } else {
        await window.cab.unlock(pwd.value);
      }
      showApp(st.version);
    } catch (ex) {
      err.textContent = ex.message;
      pwd.select();
    }
  };

  lock.replaceChildren(
    h('form', { class: 'card', onsubmit: submit },
      h('h1', {}, creating ? 'Bienvenue' : 'Cabinet'),
      h('p', {}, creating
        ? 'Choisissez le mot de passe qui protégera vos données. Notez-le en lieu sûr : sans lui, ni vos données ni vos sauvegardes ne pourront être ouvertes.'
        : 'Saisissez votre mot de passe pour ouvrir vos données.'),
      h('div', { class: 'field' }, h('label', {}, 'Mot de passe'), pwd),
      creating ? h('div', { class: 'field' }, h('label', {}, 'Confirmez le mot de passe'), pwd2) : null,
      err,
      h('button', { class: 'primary', type: 'submit' }, creating ? 'Créer ma base' : 'Ouvrir'),
    ),
  );
  pwd.focus();
}

start();
