'use strict';
// Голос, дело, фразы, скрытие с демонстрации, горячие клавиши. Загружается после app.js.
const store = {
  get(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
const copy = (text, hide) => run(null, async () => { await call('copy', text); toast('Скопировано'); if (hide) await call('win:hide'); });

// ---------- Голос: запись сама заканчивается, когда человек замолчал
let mic = null;
async function voice() {
  if (mic) return mic.stop();
  show('ai');
  const state = mic = { stop() { state.cancelled = true; } };
  const ui = (cls, text) => { $('mic').className = cls; $('mic').setAttribute('aria-label', cls ? 'Закончить запись' : 'Спросить голосом'); $('ask').placeholder = text; };
  let stream, ctx;
  try {
    ui('on', 'Говори…');
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } }); }
    catch (e) { throw new Error(e.name === 'NotFoundError' ? 'Микрофон не найден' : 'Нет доступа к микрофону. Проверь: Параметры Windows, Конфиденциальность, Микрофон.'); }
    if (state.cancelled) return;
    ctx = new AudioContext({ sampleRate: 16000 });
    const meter = ctx.createAnalyser(); meter.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(meter);
    const rec = new MediaRecorder(stream), parts = [];
    rec.ondataavailable = e => parts.push(e.data);
    const ended = new Promise(r => { rec.onstop = r; });
    state.stop = () => { if (rec.state !== 'inactive') rec.stop(); };
    rec.start();
    const buf = new Float32Array(meter.fftSize), began = performance.now();
    let spoke = 0, quiet = began, floor = 0.01;
    const timer = setInterval(() => {
      meter.getFloatTimeDomainData(buf);
      const level = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length), now = performance.now();
      floor = Math.min(0.03, level < floor ? level * .3 + floor * .7 : floor * 1.004); // подстройка под шум комнаты
      const loud = level > Math.max(0.008, floor * 3);
      $('mic').style.setProperty('--level', Math.min(1, level * 9).toFixed(2));
      if (loud) { spoke += 100; quiet = now; }
      if ((spoke > 200 && now - quiet > 1500) || now - began > 25000 || (!spoke && now - began > 7000)) state.stop();
    }, 100);
    await ended; clearInterval(timer);
    if (!spoke) throw new Error('Ничего не слышно. Проверь микрофон и попробуй ещё раз.');
    ui('busy', 'Распознаю…'); $('mic').disabled = true;
    const audio = (await ctx.decodeAudioData(await new Blob(parts).arrayBuffer())).getChannelData(0);
    const text = await call('voice:text', audio);
    if (!text) throw new Error('Не удалось разобрать слова. Скажи ещё раз.');
    ask(text);
  } catch (e) { toast(e.message, true); }
  finally {
    stream?.getTracks().forEach(t => t.stop()); ctx?.close();
    mic = null; $('mic').disabled = false; $('mic').style.removeProperty('--level'); ui('', 'Что значит статья 12.8?');
  }
}
$('mic').onclick = voice;
window.api.on('voice', voice);

// ---------- Дело: статьи для обвинения
let deal = store.get('deal', { name: '', items: [] });
const lawName = a => a.abbr || a.docTitle;
function addToCase(a) {
  if (deal.items.some(x => x.num === a.num && x.docId === a.docId && x.body === a.body)) return toast('Эта статья уже в деле');
  deal.items.push({ docId: a.docId, num: a.num, title: a.title, body: a.body, abbr: a.abbr, docTitle: a.docTitle });
  saveCase(); toast(`Добавлено в дело: ${a.num} ${lawName(a)}`);
}
function caseTexts() {
  const by = new Map();
  deal.items.forEach(a => by.set(lawName(a), [...new Set([...(by.get(lawName(a)) || []), a.num])]));
  const list = [...by].map(([law, nums]) => `${nums.join(', ')} ${law}`).join('; ');
  const who = deal.name.trim();
  return {
    short: `${who ? who + ', вы' : 'Вы'} обвиняетесь по ${deal.items.length > 1 ? 'статьям' : 'статье'} ${list}.`,
    full: (who ? `Обвиняемый: ${who}\n` : '') + deal.items.map(a => `Ст. ${a.num} ${lawName(a)}. ${[a.title, a.body].filter(Boolean).join('\n')}`).join('\n\n'),
  };
}
function saveCase() { store.set('deal', deal); renderCase(); }
function caseText() { if (deal.items.length) $('caseshort').textContent = caseTexts().short; }
function renderCase() {
  $('casecount').textContent = deal.items.length || '';
  $('casename').value = deal.name;
  $('casebox').hidden = !deal.items.length;
  $('caseitems').replaceChildren(...(deal.items.length ? deal.items.map((a, i) => {
    const n = article(a, null, true);
    n.querySelector('.acts').replaceChildren(btn('Убрать', () => { deal.items.splice(i, 1); saveCase(); }));
    return n;
  }) : [empty('Дело пустое', 'Найди статью и нажми «В дело». Здесь соберётся готовый текст обвинения.', 'Найти статью', () => show('laws'))]));
  caseText();
}
$('casename').oninput = e => { deal.name = e.target.value; store.set('deal', deal); caseText(); };
$('copyshort').onclick = () => copy(caseTexts().short);
$('copyfull').onclick = () => copy(caseTexts().full);
$('clearcase').onclick = () => { deal = { name: '', items: [] }; saveCase(); toast('Дело очищено'); };

// ---------- Фразы для чата
let phrases = store.get('phrases', [
  { title: 'Проверка документов', text: 'Здравствуйте! Предъявите, пожалуйста, документы, удостоверяющие личность.' },
  { title: 'Остановка машины', text: 'Водитель, прижмитесь к обочине и заглушите двигатель!' },
  { title: 'Права задержанного', text: 'Вы имеете право хранить молчание. Всё, что вы скажете, может быть использовано против вас в суде. Вы имеете право на адвоката. Вам понятны ваши права?' },
  { title: 'Наручники', text: '/me достал наручники и надел их на задержанного' },
  { title: 'Обыск', text: '/me провёл обыск задержанного' },
]), editing = -1;
function renderPhrases() {
  $('phraselist').replaceChildren(...phrases.map((p, i) => {
    const n = el('article', 'art'), box = el('div', 'in'), acts = el('div', 'acts');
    acts.append(btn('Копировать', () => copy(p.text)), btn('Копировать и спрятать окно', () => copy(p.text, true)),
      btn('Изменить', () => { editing = i; $('phtitle').value = p.title; $('phtext').value = p.text; $('phsave').textContent = 'Сохранить'; $('phcancel').hidden = false; $('phtitle').focus(); $('phrases').scrollTop = 0; }, 'quiet'),
      btn('Удалить', e => {
        if (e.target.textContent !== 'Точно?') { e.target.textContent = 'Точно?'; setTimeout(() => { e.target.textContent = 'Удалить'; }, 3000); return; }
        phrases.splice(i, 1); store.set('phrases', phrases); endEdit();
      }, 'quiet'));
    box.append(el('h3', '', p.title), el('div', 'body', p.text), acts); n.append(box); return n;
  }));
}
function endEdit() { editing = -1; $('phform').reset(); $('phsave').textContent = 'Добавить'; $('phcancel').hidden = true; renderPhrases(); }
$('phcancel').onclick = endEdit;
$('phform').onsubmit = e => {
  e.preventDefault();
  const text = $('phtext').value.trim(); if (!text) return toast('Напиши текст фразы', true);
  const p = { title: $('phtitle').value.trim() || text.slice(0, 40), text };
  if (editing >= 0) phrases[editing] = p; else phrases.unshift(p);
  store.set('phrases', phrases); endEdit(); toast('Сохранено');
};

// ---------- Скрытие с демонстрации экрана
$('stealth').onclick = () => run(null, () => save({ stealth: !cfg.stealth }));
$('stealthset').onchange = e => run(null, () => save({ stealth: e.target.checked }));
window.api.on('cfg', v => { cfg = v; renderCfg(); toast(cfg.stealth ? 'Окно скрыто с демонстрации' : 'Окно видно на демонстрации'); });

// ---------- Горячие клавиши
let rec = null;
document.querySelectorAll('[data-key]').forEach(b => {
  b.onclick = () => { rec = b; b.textContent = 'Нажми клавиши…'; };
  b.onblur = () => { if (rec === b) { rec = null; renderCfg(); } };
  b.onkeydown = e => {
    if (rec !== b) return;
    e.preventDefault(); e.stopPropagation();
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    rec = null;
    if (e.key === 'Escape') return renderCfg();
    const c = e.code;
    const k = /^Key[A-Z]$/.test(c) ? c[3] : /^Digit\d$/.test(c) ? c[5] : /^F\d+$/.test(c) || ['Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Delete'].includes(c) ? c : '';
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
    if (!k || (k.length === 1 && !mods.some(m => m !== 'Shift'))) { toast('Нужна F-клавиша или сочетание с Ctrl или Alt', true); return renderCfg(); }
    run(null, async () => { try { await save({ key: undefined, keys: { [b.dataset.key]: [...mods, k].join('+') } }); toast('Клавиша сохранена'); } finally { renderCfg(); } });
  };
});

// ---------- Запуск
(async () => {
  cfg = await call('set:get'); renderCfg(); renderCase(); renderPhrases(); show('laws'); await refresh();
  const bad = Object.values(cfg.keys).filter(k => !k.ok).map(k => k.acc);
  if (bad.length) toast(`Клавиша ${bad.join(', ')} занята другой программой. Выбери другую в настройках.`, true);
})().catch(e => toast(e.message, true));
