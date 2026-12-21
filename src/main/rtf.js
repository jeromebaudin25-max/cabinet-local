'use strict';
// Conversion RTF -> texte brut, suffisante pour les comptes rendus de Consult
// (RTF Windows, page de code 1252).

const CP1252 = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰',
  0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•',
  0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};

function cp1252(code) {
  return CP1252[code] || String.fromCharCode(code);
}

// Groupes dont le contenu n'est pas du texte.
const SKIP_DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl',
  'headerr', 'footerl', 'footerr', 'listtable', 'listoverridetable', 'rsidtbl', 'generator',
  'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'filetbl',
  'revtbl', 'pgdsctbl', 'mmathPr', 'fldinst',
]);

function isRtf(s) {
  return typeof s === 'string' && s.trimStart().startsWith('{\\rtf');
}

function rtfToText(input) {
  if (!isRtf(input)) return input == null ? input : String(input);
  const s = input;
  let out = '';
  const stack = [];
  let skip = false; // dans un groupe ignoré
  let ucSkip = 1; // nombre de caractères de repli après \uN
  let pendingSkip = 0;
  let i = 0;
  const n = s.length;

  const emit = (t) => {
    if (skip) return;
    if (pendingSkip > 0) {
      pendingSkip -= t.length;
      return;
    }
    out += t;
  };

  while (i < n) {
    const ch = s[i];
    if (ch === '{') {
      stack.push({ skip, ucSkip });
      i++;
      // {\*\destination ...} : destination optionnelle, à ignorer
      if (s.startsWith('\\*', i)) skip = true;
      continue;
    }
    if (ch === '}') {
      const st = stack.pop();
      if (st) {
        skip = st.skip;
        ucSkip = st.ucSkip;
      }
      i++;
      continue;
    }
    if (ch === '\\') {
      const next = s[i + 1];
      if (next === undefined) break;
      if (next === '\\' || next === '{' || next === '}') {
        emit(next);
        i += 2;
        continue;
      }
      if (next === "'") {
        const code = parseInt(s.substr(i + 2, 2), 16);
        if (!Number.isNaN(code)) emit(cp1252(code));
        i += 4;
        continue;
      }
      if (next === '~') { emit('\u00a0'); i += 2; continue; }
      if (next === '-' || next === '_') { i += 2; continue; }
      if (next === '\n' || next === '\r') { emit('\n'); i += 2; continue; }
      if (next === '*') { skip = true; i += 2; continue; }
      // mot de contrôle
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(s.slice(i + 1, i + 40));
      if (!m) { i += 2; continue; }
      const word = m[1];
      const param = m[2] !== undefined ? parseInt(m[2], 10) : null;
      i += 1 + m[0].length;
      if (SKIP_DESTINATIONS.has(word)) { skip = true; continue; }
      switch (word) {
        case 'par':
        case 'line':
        case 'sect':
          emit('\n');
          break;
        case 'tab':
          emit('\t');
          break;
        case 'emdash': emit('—'); break;
        case 'endash': emit('–'); break;
        case 'bullet': emit('•'); break;
        case 'lquote': emit('‘'); break;
        case 'rquote': emit('’'); break;
        case 'ldblquote': emit('“'); break;
        case 'rdblquote': emit('”'); break;
        case 'uc':
          ucSkip = param == null ? 1 : param;
          break;
        case 'u': {
          let code = param;
          if (code < 0) code += 65536;
          emit(String.fromCharCode(code));
          pendingSkip = ucSkip;
          break;
        }
        default:
          break;
      }
      continue;
    }
    if (ch === '\r' || ch === '\n') { i++; continue; }
    emit(ch);
    i++;
  }
  return out
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

module.exports = { rtfToText, isRtf };
