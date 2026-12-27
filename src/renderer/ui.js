// Petits outils d'interface. Tout le texte passe par textContent : aucune
// donnée importée n'est interprétée comme du HTML.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer = null;
export function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), isError ? 6000 : 3000);
}

/** Exécute une action et affiche l'erreur éventuelle. */
export async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(e.message || String(e), true);
    return undefined;
  }
}

export function frDate(iso) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function money(v, devise = 'EUR') {
  if (v == null || v === '') return '';
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise }).format(v);
  } catch (e) {
    return `${Number(v).toFixed(2)} ${devise}`;
  }
}

export function age(iso) {
  if (!iso) return '';
  const b = new Date(iso);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a >= 0 && a < 130 ? `${a} ans` : '';
}

/**
 * Formulaire simple à partir d'une description de champs.
 * fields: [{ name, label, type: text|date|number|textarea|select|checkbox|email|tel, options, wide }]
 * Retourne { el, read() }.
 */
function suggestVilles(cpInput, villeInput, paysInput) {
  const choix = h('div', { class: 'suggestions' });
  villeInput.after(choix);
  let tour = 0;
  const maj = async () => {
    const t = ++tour;
    const villes = await api('villesPourCP', cpInput.value, paysInput ? paysInput.value : '');
    if (t !== tour) return;
    choix.replaceChildren();
    if (villes.length === 1 && villeInput.value.trim().toUpperCase() !== villes[0]) {
      villeInput.value = villes[0];
      villeInput.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (villes.length > 1 && !villes.includes(villeInput.value.trim().toUpperCase())) {
      choix.append(...villes.map((v) => h('button', { type: 'button', class: 'small', onclick: () => {
        villeInput.value = v;
        villeInput.dispatchEvent(new Event('input', { bubbles: true }));
        choix.replaceChildren();
      } }, v)));
    }
  };
  cpInput.addEventListener('input', () => { if (/^\d{4,5}$/.test(cpInput.value.trim())) maj().catch(() => {}); else choix.replaceChildren(); });
}

export function form(fields, values = {}) {
  const inputs = {};
  const grid = h('div', { class: 'grid' });
  for (const f of fields) {
    if (f.section) {
      grid.append(h('h2', { class: 'field wide section' }, f.section));
      continue;
    }
    const v = values[f.name];
    let input;
    if (f.type === 'textarea') {
      input = h('textarea', { rows: f.rows || 4 });
      input.value = v ?? '';
    } else if (f.type === 'select') {
      input = h('select', {}, h('option', { value: '' }, ''),
        (f.options || []).map((o) => h('option', { value: String(o.value) }, o.label)));
      input.value = v == null ? '' : String(v);
    } else if (f.type === 'checkbox') {
      input = h('input', { type: 'checkbox', checked: !!v });
    } else {
      input = h('input', { type: f.type || 'text', step: f.step || null });
      input.value = v ?? '';
    }
    inputs[f.name] = { input, f };
    if (f.type === 'checkbox') {
      grid.append(h('div', { class: 'field check' + (f.wide ? ' wide' : '') }, h('label', {}, input, f.label)));
    } else {
      grid.append(h('div', { class: 'field' + (f.wide ? ' wide' : '') }, h('label', {}, f.label), input));
    }
  }
  // Code postal : propose les villes correspondantes (cp -> ville, payeur_cp -> payeur_ville…).
  for (const name of Object.keys(inputs)) {
    if (!/(^|_)cp$/.test(name)) continue;
    const ville = inputs[name.replace(/cp$/, 'ville')];
    if (ville) suggestVilles(inputs[name].input, ville.input, (inputs[name.replace(/cp$/, 'pays')] || {}).input);
  }
  return {
    el: grid,
    inputs,
    read() {
      const out = {};
      for (const [name, { input, f }] of Object.entries(inputs)) {
        if (f.type === 'checkbox') out[name] = input.checked ? 1 : 0;
        else if (f.type === 'number') out[name] = input.value === '' ? null : Number(input.value);
        else if (f.type === 'select' && f.numeric) out[name] = input.value === '' ? null : Number(input.value);
        else out[name] = input.value.trim() === '' ? null : input.value;
      }
      return out;
    },
  };
}

export function api(name, ...args) {
  return window.cab.api(name, ...args);
}

/** Réaffiche la page courante. */
export function refresh() {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Comme el.append, mais ignore null/false et aplatit les tableaux. */
export function put(el, ...children) {
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}


/**
 * Jauge du chiffre d'affaires encaissé face aux seuils de franchise de TVA et
 * au plafond de la micro-entreprise. `compact` pour le menu de gauche.
 */
export function jaugeFranchise(e, compact = false) {
  const eur = (v) => money(v, 'EUR').replace(/,00\s/, '\u00a0');
  const ligne = (titre, seuil, marque, aide) => {
    const pct = seuil > 0 ? e.ca / seuil : 0;
    const niveau = pct >= 1 ? 'ko' : pct >= 0.8 ? 'warn' : 'ok';
    const reste = seuil - e.ca;
    const bar = h('div', { class: 'jauge-bar' },
      h('div', { class: `jauge-fill ${niveau}`, style: null }),
      marque ? h('div', { class: 'jauge-mark', title: aide || '' }) : null);
    bar.firstChild.style.width = `${Math.min(100, Math.round(pct * 100))}%`;
    if (marque) bar.lastChild.style.left = `${Math.min(100, (marque / seuil) * 100)}%`;
    return h('div', { class: 'jauge' },
      h('div', { class: 'jauge-titre' }, h('span', {}, titre), h('span', {}, `${Math.round(pct * 100)} %`)),
      bar,
      h('div', { class: `jauge-reste ${niveau}` }, reste >= 0 ? `Reste ${eur(reste)} avant ${eur(seuil)}` : `Dépassé de ${eur(-reste)} (seuil ${eur(seuil)})`));
  };
  if (compact) {
    return h('div', { class: 'jauge-box compact', title: `Chiffre d'affaires encaissé en ${e.annee} : ${eur(e.ca)}` },
      h('div', { class: 'jauge-annee' }, `CA ${e.annee} : ${eur(e.ca)}`),
      ligne('Franchise TVA', e.seuil),
      ligne('Plafond micro', e.plafond_micro));
  }
  return h('div', { class: 'panel jauge-box' },
    h('h2', {}, `Chiffre d'affaires encaissé en ${e.annee} : ${eur(e.ca)}`),
    ligne('Franchise de TVA (seuil de base)', e.seuil),
    e.ca > e.seuil ? ligne('Franchise de TVA (seuil majoré : la TVA est due dès son dépassement)', e.seuil_majore) : null,
    ligne('Plafond de la micro-entreprise', e.plafond_micro),
    h('p', { class: 'muted' }, `Encaissements en euros des cabinets comptés pour la micro-entreprise. En ${e.annee - 1} : ${eur(e.caPrecedent)}.`,
      e.caPrecedent > e.seuil ? ` Attention : ${e.annee - 1} a dépassé le seuil de base, la franchise ne s'applique plus en ${e.annee}.` : ''));
}
