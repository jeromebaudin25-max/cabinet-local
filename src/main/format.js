'use strict';
// Mise en forme des dates et montants (français), sans dépendre de la langue du système.

const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

function parts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

/** 2026-12-18 -> 18/12/2026 */
function dateCourte(iso) {
  const p = parts(iso);
  return p ? `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}` : '';
}

/** 2026-12-18 -> Vendredi 18 Décembre 2026 */
function dateLongue(iso) {
  const p = parts(iso);
  if (!p) return '';
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  return `${JOURS[wd]} ${String(p.d).padStart(2, '0')} ${MOIS[p.m - 1]} ${p.y}`;
}

function nomMois(m) {
  return MOIS[m - 1];
}

const SYMBOLES = { EUR: '€', CHF: 'CHF', USD: '$', GBP: '£' };

/** 54.16, 'EUR' -> « 54,16 € » */
function montant(v, devise = 'EUR') {
  const n = Number(v) || 0;
  const s = n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  const sym = SYMBOLES[devise] || devise;
  return `${s} ${sym}`;
}

module.exports = { dateCourte, dateLongue, nomMois, montant };
