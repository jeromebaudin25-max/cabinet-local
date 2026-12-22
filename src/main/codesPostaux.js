'use strict';
// Villes correspondant à un code postal, hors connexion.
// Sources : La Poste / Etalab via le paquet codes-postaux (Licence Ouverte)
// pour la France, GeoNames (CC BY 4.0) pour la Suisse.
let data = null;

function villesPourCP(cp, pays) {
  const code = String(cp || '').replace(/\s/g, '');
  if (!/^\d{4,5}$/.test(code)) return [];
  data = data || require('./data/codes-postaux.json');
  const p = String(pays || '').trim().toLowerCase();
  let table;
  if (/^(suisse|switzerland|schweiz|svizzera|ch)$/.test(p)) table = data.CH;
  else if (!p || /^(france|fr)$/.test(p)) table = code.length === 4 ? data.CH : data.FR;
  else return [];
  return table[code] ? table[code].split('|') : [];
}

module.exports = { villesPourCP };
