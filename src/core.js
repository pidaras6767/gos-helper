// Разбор законов на статьи и поиск по ним. Без зависимостей от Electron.
'use strict';

const HEADER = /^\s*(?:статья|ст\.)\s*№?\s*(\d+(?:[.\-]\d+)*)\s*[.:)]?\s*[-–—]?\s*(.*)$/i;
const NUMBERED = /^\s*(\d+(?:\.\d+)+)\s*[.:)]?\s*[-–—]?\s*(\S.*)$/;
const CHAPTER = /^\s*(?:глава|раздел)\s+[\dIVXLCМХ]+/i;
const NUM_CHAPTER = /^\s*\d+\s*[.)]\s+\S/;
const LONG_TITLE = 170;

const normNum = n => n.replace(/-/g, '.');
const clean = s => s.replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').replace(/\r/g, '');

function parseLaw(text) {
  const lines = clean(text).split('\n').map(l => l.trim());
  const headerMode = lines.filter(l => HEADER.test(l)).length >= 2;
  const out = [];
  let chapter = '';
  let cur = { num: '', title: 'Общая часть', chapter: '', lines: [] };
  const push = () => {
    const body = cur.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (cur.num || body) out.push({ num: cur.num, title: cur.title, chapter: cur.chapter, body });
  };
  for (const line of lines) {
    const m = headerMode ? HEADER.exec(line) : NUMBERED.exec(line);
    if (m) {
      push();
      const long = m[2].length > LONG_TITLE;
      cur = { num: normNum(m[1]), title: long ? '' : m[2].trim(), chapter, lines: long ? [m[2]] : [] };
    } else if (CHAPTER.test(line) || (!headerMode && NUM_CHAPTER.test(line))) {
      push();
      chapter = line;
      cur = { num: '', title: line, chapter, lines: [] };
    } else cur.lines.push(line);
  }
  push();
  // Оглавление в начале темы повторяет заголовки без текста: такие дубли убираем.
  const withBody = new Set(out.filter(a => a.num && a.body).map(a => a.num + '|' + a.title.toLowerCase()));
  const seen = new Set();
  return out.filter(a => {
    if (!a.num) return true;
    const k = a.num + '|' + a.title.toLowerCase();
    if (!a.body && (withBody.has(k) || seen.has(k))) return false;
    seen.add(k);
    return true;
  });
}

// «Уголовно-процессуальный кодекс штата» -> «УПК»
function makeAbbr(title) {
  const words = title.split(/[^а-яёa-z]+/i).filter(Boolean);
  const end = words.findIndex(w => /^кодекс/i.test(w));
  if (end < 1) return '';
  return words.slice(0, end + 1).filter(w => w.length > 2).slice(-3).map(w => w[0].toUpperCase()).join('');
}

const ENDINGS = /(?:иями|ями|ами|иях|ях|ах|ого|его|ому|ему|ыми|ими|ться|тся|ешь|ишь|ают|яют|ует|ить|ать|ять|еть|ией|ой|ей|ий|ый|ая|яя|ое|ее|ые|ие|ых|их|ую|юю|ом|ем|ам|ям|ов|ев|ию|ия|ии|ся|а|я|о|е|ы|и|у|ю|ь|й)$/;
function stem(w) {
  w = w.toLowerCase().replace(/ё/g, 'е');
  if (w.length < 4) return w;
  const s = w.replace(ENDINGS, '');
  return s.length >= 3 ? s : w;
}
const words = s => s.toLowerCase().match(/[а-яёa-z]+|\d+(?:\.\d+)*/gi) || [];
const STOP = new Set(('и в во на не что то как а по но за из у от о об к с со для ли же бы это эта этот эти мне меня я ты он она они мы вы если будет есть был была ' +
  'какой какая какие каком чем кто где когда или до при значит означает скажи расскажи говорит подскажи статья статьи статью статье статей ст ч часть части п пункт про можно').split(' '));
const terms = q => [...new Set(words(q).filter(w => !STOP.has(w)).map(stem))];

function buildIndex(docs) {
  const items = [];
  for (const d of docs) (d.arts || parseLaw(d.raw)).forEach((a, i) => {
    const tf = new Map();
    const add = (s, k) => words(s).forEach(w => { const t = stem(w); tf.set(t, (tf.get(t) || 0) + k); });
    add(a.title, 3); add(a.body, 1); add(a.chapter, 0.5);
    items.push({ ...a, id: d.id + ':' + i, docId: d.id, docTitle: d.title, abbr: d.abbr || '', tf,
      len: [...tf.values()].reduce((x, y) => x + y, 0) });
  });
  const df = new Map();
  for (const it of items) for (const t of it.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  return { docs, items, df, avg: items.reduce((s, i) => s + i.len, 0) / (items.length || 1) };
}

// Какие кодексы названы в вопросе: по сокращению (УК) или по слову из названия (уголовный)
function mentionedDocs(index, q) {
  const raw = (q.match(/[а-яёa-z]+/gi) || []);
  const up = new Set(raw.map(w => w.toUpperCase()));
  const byAbbr = index.docs.filter(d => d.abbr && up.has(d.abbr.toUpperCase()));
  if (byAbbr.length) return byAbbr.map(d => d.id);
  if (!raw.some(w => /^(кодекс|закон)/i.test(w))) return [];
  const qs = new Set(raw.filter(w => w.length > 4 && !/^(кодекс|закон|штат|андреас|стать)/i.test(w)).map(stem));
  return index.docs.filter(d => words(d.title).some(w => qs.has(stem(w)))).map(d => d.id);
}

function refNumbers(q) {
  const out = [];
  const re = /(^|[^\d.])((?:(?:стать[а-яё]*|ст\.?|пункт[а-яё]*|п\.)\s*№?\s*)?)(\d+(?:[.\-]\d+)*)/gi;
  let m;
  while ((m = re.exec(q))) if (m[2] || /[.\-]/.test(m[3])) out.push(normNum(m[3]));
  return [...new Set(out)];
}

function clause(body, num) {
  const lines = body.split('\n');
  const esc = num.replace(/\./g, '\\.');
  const start = lines.findIndex(l => new RegExp('^\\s*' + esc + '(?![\\d]|\\.\\d)').test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && (!/^\s*\d+(?:\.\d+)+/.test(lines[end]) || lines[end].trim().startsWith(num + '.'))) end++;
  return lines.slice(start, end).join('\n').trim();
}

// Точный поиск по номеру. missing: номера, которых в базе нет.
function lookup(index, q) {
  const nums = refNumbers(q), only = mentionedDocs(index, q);
  const pool = only.length ? index.items.filter(i => only.includes(i.docId)) : index.items;
  const hits = [], missing = [];
  for (const n of nums) {
    let found = pool.filter(i => i.num === n);
    if (!found.length) found = pool.map(i => {
      const c = n.includes('.') && clause(i.body, n);
      return c ? { ...i, num: n, parent: i.num, body: c } : null;
    }).filter(Boolean);
    found.length ? hits.push(...found) : missing.push(n);
  }
  return { nums, hits, missing };
}

function search(index, q, { limit = 200, docId = null, any = false } = {}) {
  const pool = docId ? index.items.filter(i => i.docId === docId) : index.items;
  const ids = new Set(), out = [];
  const add = it => { if (!ids.has(it.id) && out.length < limit) { ids.add(it.id); out.push(it); } };
  const ref = lookup(index, q);
  ref.hits.filter(h => !docId || h.docId === docId).forEach(h => add(index.items.find(i => i.id === h.id)));
  const pure = /^[\d.\-]+$/.test(q.trim());
  if (pure) {
    const p = normNum(q.trim()).replace(/\.$/, '');
    pool.filter(i => i.num === p || i.num.startsWith(p + '.')).forEach(add);
  }
  const ts = terms(q).filter(t => !ref.nums.includes(t));
  if (!ts.length) return out;
  const vocab = [...index.df.keys()];
  const groups = ts.map(t => vocab.filter(v => v === t || (t.length >= 3 && v.startsWith(t))));
  const N = index.items.length, phrase = q.trim().toLowerCase();
  const scored = [];
  for (const it of pool) {
    let s = 0, matched = 0;
    for (const g of groups) {
      let tf = 0, df = 1;
      for (const v of g) if (it.tf.has(v)) { tf += it.tf.get(v); df = Math.max(df, index.df.get(v)); }
      if (!tf) continue;
      matched++;
      s += Math.log(1 + (N - df + .5) / (df + .5)) * tf * 2.2 / (tf + 1.2 * (.25 + .75 * it.len / index.avg));
    }
    if (!matched) continue;
    if (ts.length > 1 && (it.title + ' ' + it.body).toLowerCase().includes(phrase)) s += 5;
    scored.push({ it, s, all: matched === groups.length });
  }
  const strict = scored.filter(x => x.all);
  (any || !strict.length ? scored : strict).sort((a, b) => b.s - a.s).forEach(x => add(x.it));
  return out;
}

// Распознанная речь: «статья 12 8», «10.4 точка один» -> «12.8», «10.4.1»
const NUMS = { один: 1, одна: 1, два: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10 };
function fixSpeech(s) {
  const n = '(\\d+|' + Object.keys(NUMS).join('|') + ')(?![а-яё\\d])';
  const dot = new RegExp('(\\d+(?:[.\\-]\\d+)*)[\\s,]*точ[а-яё]*[\\s,]*' + n, 'gi');
  const pair = /(стат[а-яё]*\s+\d+(?:[.\-]\d+)*)\s+(\d+)(?![\d$%]|\s*(?:часть|ч\.|сут|год|лет|мес|дн|тыс|км))/gi;
  const val = x => NUMS[x.toLowerCase()] ?? x;
  for (let i = 0; i < 3; i++) s = s.replace(dot, (_, a, b) => a + '.' + val(b)).replace(pair, '$1.$2');
  return s;
}

const publicItem = ({ tf, len, ...r }) => r;
module.exports = { parseLaw, makeAbbr, buildIndex, lookup, search, terms, stem, refNumbers, fixSpeech, publicItem };
