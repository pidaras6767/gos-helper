'use strict';
const $ = id => document.getElementById(id);
const call = window.api.call;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (text, fn, cls) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };

let db = { docs: [], items: [] }, docId = null, cfg = {}, models = null;

let toastT;
function toast(text, bad) {
  const t = $('toast'); t.textContent = text; t.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = bad ? 'bad' : ''; }, bad ? 6000 : 2600);
}
// Блокирует кнопку на время работы и показывает ошибку
async function run(b, fn) {
  if (b) b.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (b) b.disabled = false; }
}
const plural = (n, a, b, c) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c);
const nArts = n => plural(n, 'статья', 'статьи', 'статей');

// ---------- Вкладки
const tabs = [...document.querySelectorAll('[data-tab]')];
function show(name) {
  tabs.forEach(t => { const on = t.dataset.tab === name; t.setAttribute('aria-selected', on); $(t.dataset.tab).hidden = !on; });
  if (name === 'laws') $('q').focus();
  if (name === 'ai') $('ask').focus();
  if (name === 'settings') loadModels();
}
tabs.forEach(t => { t.onclick = () => show(t.dataset.tab); });

// ---------- Карточка статьи. Подсвечиваем слова, которые начинаются с основы из запроса.
const END = /(?:ями|ами|ого|его|ому|ему|ыми|ими|ить|ать|ять|еть|ой|ей|ий|ый|ая|яя|ое|ее|ые|ие|ых|их|ую|юю|ом|ем|ам|ям|ов|ев|ию|ия|ии|а|я|о|е|ы|и|у|ю|ь)$/;
function marker(q) {
  const parts = (q.toLowerCase().match(/[а-яёa-z]{3,}|\d+(?:\.\d+)*/g) || []).map(w => {
    if (/\d/.test(w)) return w.replace(/\./g, '\\.') + '(?!\\d)';
    const s = w.length > 3 ? w.replace(END, '') : w;
    return (s.length >= 3 ? s : w).replace(/[её]/g, '[её]') + '[а-яёa-z]*';
  });
  return parts.length ? new RegExp('(?<![а-яёa-z\\d.])(?:' + parts.join('|') + ')', 'gi') : null;
}
function fill(node, text, re) {
  let at = 0;
  if (re) for (const m of text.matchAll(re)) { node.append(text.slice(at, m.index), el('mark', '', m[0])); at = m.index + m[0].length; }
  node.append(text.slice(at));
  return node;
}
function article(a, re, inChat) {
  const n = el('article', 'art');
  if (a.num) n.append(el('span', 'plate', a.num));
  const box = el('div', 'in');
  box.append(el('div', 'src', [a.docTitle, a.parent && 'пункт статьи ' + a.parent, a.chapter !== a.title && a.chapter].filter(Boolean).join(' · ')));
  if (a.title) box.append(fill(el('h3'), a.title, re));
  if (a.body) box.append(fill(el('div', 'body'), a.body, re));
  const acts = el('div', 'acts');
  acts.append(btn('Копировать', () => run(null, async () => {
    await call('copy', `${a.num ? 'Статья ' + a.num + '. ' : ''}${a.title}\n${a.body}`.trim()); toast('Скопировано');
  })));
  if (!inChat && a.num) acts.append(btn('Спросить ИИ', () => { show('ai'); ask(`Что значит статья ${a.num}${a.abbr ? ' ' + a.abbr : ''}?`); }));
  if (a.num) acts.append(btn('В дело', () => addToCase(a)));
  if (inChat) acts.append(btn('Открыть в законах', () => openArticle(a)));
  const url = db.docs.find(d => d.id === a.docId)?.url;
  if (url) acts.append(btn('Тема на форуме', () => call('link', url), 'quiet'));
  box.append(acts); n.append(box);
  return n;
}
function empty(title, text, label, fn) {
  const d = el('div', 'empty'); d.append(el('h2', '', title), el('p', '', text));
  if (label) d.append(btn(label, fn, 'primary'));
  return d;
}

// ---------- Законы. Длинный список дорисовывается по мере прокрутки.
let pending = [], pendingRe = null, seq = 0;
function more(n = 60) { $('cards').append(...pending.splice(0, n).map(a => article(a, pendingRe))); }
$('list').onscroll = () => { const l = $('list'); if (pending.length && l.scrollTop + l.clientHeight > l.scrollHeight - 1200) more(); };

async function renderLaws() {
  const me = ++seq, q = $('q').value.trim(), list = $('cards');
  let items;
  try { items = q ? await call('db:search', q, docId) : db.items.filter(i => !docId || i.docId === docId); } catch (e) { return toast(e.message, true); }
  if (me !== seq) return;
  list.replaceChildren(); $('list').scrollTop = 0; pending = [];
  $('lawtitle').textContent = db.docs.find(d => d.id === docId)?.title || 'Законы';
  $('count').textContent = q && db.items.length ? (items.length >= 200 ? 'первые 200' : 'найдено ' + items.length) : '';
  if (picking || (!cfg.server && !db.docs.length)) return list.append(picker());
  if (!db.docs.length) return list.append(empty('Законов пока нет', 'Открой форум, войди в аккаунт и добавь раздел с законами своего сервера. Здесь появятся все статьи с поиском.', 'Добавить законы', () => show('base')));
  if (!items.length) return list.append(empty('Ничего не нашлось', docId ? 'Поиск идёт только по выбранному закону.' : 'Попробуй другое слово или номер статьи.', docId && 'Искать во всех', () => { docId = null; renderDocs(); renderLaws(); }));
  pending = [...items]; pendingRe = q ? marker(q) : null; more();
}
// Выбор сервера: у каждого свои законы
let picking = false;
async function setServer(name) {
  picking = false;
  await save({ server: name });
  docId = null; chat = []; current?.done(); $('chat').replaceChildren(); $('q').value = '';
  await refresh();
}
function picker() {
  const d = el('div', 'empty'), g = el('div', 'servers');
  d.append(el('h2', '', 'На каком сервере играешь?'), el('p', '', 'Законы на серверах разные. Поменять выбор можно в меню слева.'), g);
  cfg.catalog.servers.forEach(s => { const b = btn('', () => run(b, () => setServer(s.name))); b.append(el('b', '', s.name), el('small', '', s.arts ? nArts(s.arts) : '')); g.append(b); });
  return d;
}
$('server').onclick = () => { picking = !picking; show('laws'); renderLaws(); };
function renderDocs() {
  const mk = (id, title, n) => {
    const b = btn('', () => { picking = false; docId = id; renderDocs(); show('laws'); renderLaws(); });
    b.setAttribute('aria-pressed', docId === id); b.append(el('span', '', title), el('span', '', n)); return b;
  };
  $('doclist').replaceChildren(...(db.docs.length ? [mk(null, 'Все законы', db.docs.reduce((s, d) => s + d.count, 0)), ...db.docs.map(d => mk(d.id, d.title, d.count))] : []));
}
function openArticle(a) {
  picking = false; docId = a.docId; $('q').value = a.parent || a.num || a.title; renderDocs(); show('laws'); renderLaws();
}
let qT;
$('q').oninput = () => { picking = false; if ($('laws').hidden) show('laws'); clearTimeout(qT); qT = setTimeout(renderLaws, 110); };

async function refresh() {
  db = await call('db:get');
  if (docId && !db.docs.some(d => d.id === docId)) docId = null;
  renderDocs(); renderBase(); await renderLaws(); if (!chat.length && !current) renderHello();
}

// ---------- ИИ помощник
let chat = [], current = null;
function renderHello() {
  $('chat').replaceChildren(db.docs.length
    ? empty('Спроси про закон', 'Назови номер статьи или опиши ситуацию. Текст статьи берётся прямо из базы, а ИИ его объясняет.')
    : empty('Сначала нужны законы', 'Помощник отвечает только по законам твоего сервера.', cfg.server ? 'Добавить законы' : 'Выбрать сервер', () => show(cfg.server ? 'base' : 'laws')));
}
function inline(node, s) {
  s.split(/(\*\*[^*]+\*\*)/).forEach(p => node.append(/^\*\*[^*]+\*\*$/.test(p) ? el('b', '', p.slice(2, -2)) : p)); return node;
}
function rich(node, text) {
  node.replaceChildren(); let ul = null;
  for (const l of text.split('\n')) {
    const m = /^\s*[-*•]\s+(.*)/.exec(l);
    if (m) { if (!ul) node.append(ul = el('ul')); ul.append(inline(el('li'), m[1])); }
    else { ul = null; if (l.trim()) node.append(inline(el('p'), l.replace(/^#+\s*/, ''))); }
  }
}
const busy = on => { $('sendbtn').textContent = on ? 'Стоп' : 'Спросить'; };
async function stop() { const c = current; if (!c) return; c.stopped = true; c.done(); c.finish(); await call('ai:stop'); }

async function ask(question) {
  question = question.trim();
  if (!question) return;
  if (!db.docs.length) return toast(cfg.server ? 'Сначала добавь законы во вкладке «База»' : 'Сначала выбери сервер в меню слева', true);
  await stop();
  const box = $('chat');
  if (!chat.length) box.querySelector('.empty')?.remove();
  const bot = el('div', 'bot'), cards = el('div'), txt = el('div', 'txt'), wait = el('p', 'note', 'Ищу в законах…'), tail = el('div');
  const mine = el('div', 'me', question);
  bot.append(cards, wait, txt, tail); box.append(mine, bot);
  mine.scrollIntoView({ block: 'start' });
  const history = chat.slice(-6);
  const me = current = { id: crypto.randomUUID(), text: '', facts: '', told: false, stopped: false, cards, wait, txt, tail,
    done() { wait.remove(); if (current === me) { current = null; busy(false); } } };
  const ended = new Promise(r => { me.finish = r; });
  busy(true);
  try { await call('ai:ask', me.id, question, history); const err = await ended; if (err) throw new Error(err); }
  catch (e) { me.told = true; tail.prepend(el('p', 'err', e.message)); }
  if (!me.text && !me.told) tail.prepend(el('p', 'note', me.stopped ? 'Остановлено.' : 'Модель не ответила. Спроси ещё раз или выбери другую модель.'));
  chat.push({ role: 'user', content: question }, { role: 'assistant', content: me.text || me.facts || 'Ответа нет.' });
  me.done();
}
window.api.on('ai:event', ev => {
  const c = current; if (!c || ev.id !== c.id) return;
  if (ev.type === 'end') return c.finish(ev.error);
  const box = $('chat'), stick = box.scrollTop + box.clientHeight > box.scrollHeight - 60;
  if (ev.type === 'exact' || ev.type === 'similar') {
    if (ev.type === 'similar') c.cards.append(el('p', 'note', 'Похожие статьи из базы:'));
    ev.items.forEach(a => c.cards.append(article(a, null, true)));
    c.facts = ev.items.map(a => `${a.abbr || a.docTitle} ${a.num} ${a.title}`).join('; ');
    c.wait.textContent = 'ИИ объясняет…';
  }
  if (ev.type === 'sources') {
    c.wait.textContent = 'ИИ читает статьи…';
    const u = el('div', 'used'); u.append('Проверены:');
    ev.items.filter(a => a.num).slice(0, 10).forEach(a => { const b = btn('', () => openArticle(a)); b.setAttribute('aria-label', `${a.num}, ${a.docTitle}`); b.append(el('span', 'plate small', a.num)); u.append(b); });
    if (u.childElementCount) c.tail.append(u);
  }
  if (ev.type === 'missing') { c.told = true; c.cards.append(el('p', '', `Номера ${ev.nums.join(', ')} в базе нет. Проверь номер или обнови законы.`)); }
  if (ev.type === 'nothing') { c.told = true; c.cards.append(el('p', '', 'В базе ничего похожего не нашлось. Попробуй описать иначе.')); }
  if (ev.type === 'nokey') { c.told = true; const p = el('p', 'note', 'Чтобы ИИ объяснял статьи, добавь ключ OpenRouter и выбери модель.'); p.append(btn('Настроить', () => show('settings'))); c.tail.append(p); }
  if (ev.type === 'text') { c.wait.remove(); c.text += ev.text; rich(c.txt, c.text); }
  if (stick) box.scrollTop = box.scrollHeight;
});
const grow = () => { const a = $('ask'); a.style.height = 'auto'; a.style.height = a.scrollHeight + 2 + 'px'; };
$('ask').oninput = grow;
function submitAsk() { const v = $('ask').value; if (!v.trim()) return; $('ask').value = ''; grow(); ask(v); }
$('ask').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submitAsk(); } };
$('askform').onsubmit = e => { e.preventDefault(); if (current && !$('ask').value.trim()) stop(); else submitAsk(); };

// ---------- База
const report = r => toast(`${r.updated ? 'Обновлено' : 'Добавлено'}: ${r.title}, ${nArts(r.count)}`);
function docRow(d) {
  const row = el('div', 'doc'), t = el('input'), a = el('input');
  t.value = d.title; a.value = d.abbr; a.placeholder = 'УК';
  t.setAttribute('aria-label', 'Название'); a.setAttribute('aria-label', 'Сокращение');
  const save = btn('Сохранить', () => run(save, async () => { await call('db:edit', d.id, { title: t.value, abbr: a.value }); await refresh(); toast('Сохранено'); }));
  let sure = false;
  const del = btn('Удалить', () => {
    if (!sure) { sure = true; del.textContent = 'Точно?'; setTimeout(() => { sure = false; del.textContent = 'Удалить'; }, 3000); return; }
    run(del, async () => { await call('db:delete', d.id); await refresh(); toast('Удалено: ' + d.title); });
  });
  row.append(t, a, save, del, el('small', '', (d.count ? nArts(d.count) : 'Статьи не распознаны, но поиск по тексту работает') + ', обновлено ' + new Date(d.updated).toLocaleDateString('ru')));
  return row;
}
function renderBase() {
  const s = cfg.catalog.servers.find(x => x.name === cfg.server);
  $('builtin').parentElement.hidden = !cfg.catalog.date;
  $('builtin').textContent = s ? `${s.name}: ${plural(s.laws, 'закон', 'закона', 'законов')}, ${nArts(s.arts)}. Собрано с форума ${new Date(cfg.catalog.date).toLocaleDateString('ru')}. После этой даты законы могли измениться.` : 'Выбери сервер в меню слева.';
  const own = db.docs.filter(d => d.own);
  $('docs').replaceChildren(...(own.length ? own.map(docRow) : [el('p', '', 'Пока пусто.')]));
}

$('forumform').onsubmit = e => { e.preventDefault(); run(e.submitter, async () => {
  let u = $('furl').value.trim();
  if (!u) throw new Error('Вставь ссылку на форум');
  if (!/^https?:/i.test(u)) u = 'https://' + u;
  await call('forum:open', u); $('furl').value = u;
}); };
window.api.on('forum:state', s => { $('fctl').hidden = !s.open; if (s.open) $('ftitle').textContent = s.title || s.url; else $('threads').hidden = true; });
$('fpage').onclick = e => run(e.target, async () => { const r = await call('forum:page'); await refresh(); report(r); });
$('fthreads').onclick = e => run(e.target, async () => {
  const list = await call('forum:threads');
  if (!list.length) throw new Error('На этой странице нет списка тем. Открой раздел форума или добавь одну тему.');
  const sc = el('div', 'scroll'), known = new Set(db.docs.map(d => d.url));
  const checks = list.map(t => {
    const l = el('label', 'check'), i = el('input'); i.type = 'checkbox'; i.value = t.url;
    i.checked = known.has(t.url) || /кодекс|закон|конституц|устав|постановлен|указ/i.test(t.title);
    l.append(i, t.title); sc.append(l); return i;
  });
  const go = btn('Добавить отмеченные', () => run(go, async () => {
    const pick = checks.filter(c => c.checked), bad = [];
    if (!pick.length) throw new Error('Отметь хотя бы одну тему');
    for (let i = 0; i < pick.length; i++) {
      go.textContent = `Загружаю ${i + 1} из ${pick.length}`;
      try { await call('forum:thread', pick[i].value); } catch (err) { bad.push(err.message); }
    }
    go.textContent = 'Добавить отмеченные'; await refresh();
    toast(`Загружено ${pick.length - bad.length} из ${pick.length}.` + (bad.length ? ' ' + bad[0] : ''), bad.length > 0);
  }), 'primary');
  $('threads').replaceChildren(sc, go); $('threads').hidden = false;
});
$('pasteform').onsubmit = e => { e.preventDefault(); run(e.submitter, async () => {
  if (!$('ptitle').value.trim()) throw new Error('Напиши название закона');
  const r = await call('db:paste', { title: $('ptitle').value, raw: $('ptext').value });
  $('pasteform').reset(); await refresh(); report(r);
}); };
$('files').onclick = e => run(e.target, async () => { const r = await call('db:files'); if (r.length) { await refresh(); r.length === 1 ? report(r[0]) : toast('Добавлено файлов: ' + r.length); } });

// ---------- Настройки
function renderCfg() {
  $('server').textContent = cfg.server || 'Выбрать';
  $('hk').textContent = cfg.keys.show.acc;
  document.querySelectorAll('[data-key]').forEach(b => { const k = cfg.keys[b.dataset.key]; b.textContent = k.acc + (k.ok ? '' : ' (занята)'); });
  $('stealth').setAttribute('aria-pressed', cfg.stealth); $('stealth').lastChild.textContent = cfg.stealth ? 'Скрыто с демки' : 'Видно на демке'; $('stealthset').checked = cfg.stealth;
  $('ontop').checked = cfg.onTop; $('curmodel').textContent = cfg.modelName || 'не выбрана';
  $('key').placeholder = cfg.hasKey ? 'Ключ сохранён' : 'sk-or-…'; $('delkey').hidden = !cfg.hasKey;
}
const save = async p => { cfg = await call('set:save', p); renderCfg(); };
async function loadModels() {
  if (models) return;
  $('models').replaceChildren(el('p', '', 'Загружаю список моделей…'));
  try { models = await call('ai:models'); renderModels(); }
  catch { const p = el('p', '', 'Список моделей не загрузился. '); p.append(btn('Повторить', loadModels)); $('models').replaceChildren(p); }
}
const price = m => !m.inp && !m.out ? 'бесплатно' : `$${+m.inp.toFixed(2)} / $${+m.out.toFixed(2)} за 1 млн токенов`;
function renderModels() {
  if (!models) return;
  const q = $('mq').value.toLowerCase().trim();
  const l = models.filter(m => (!$('free').checked || (!m.inp && !m.out)) && (m.name + ' ' + m.id).toLowerCase().includes(q));
  $('models').replaceChildren(...(l.length ? l.map(m => {
    const b = btn('', () => run(null, async () => {
      await save({ model: m.id, modelName: m.name });
      $('models').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); toast('Модель: ' + m.name);
    }));
    b.setAttribute('aria-pressed', m.id === cfg.model); b.append(el('span', '', m.name), el('small', '', price(m))); return b;
  }) : [el('p', '', 'Такой модели нет.')]));
}
$('mq').oninput = $('free').onchange = renderModels;
$('keyform').onsubmit = e => { e.preventDefault(); run(e.submitter, async () => {
  const k = $('key').value.trim(); if (!k) throw new Error('Вставь ключ');
  await save({ key: k }); $('key').value = ''; toast('Ключ сохранён');
}); };
$('delkey').onclick = e => run(e.target, async () => { await save({ key: '' }); toast('Ключ удалён'); });
$('ontop').onchange = e => run(null, () => save({ onTop: e.target.checked }));
$('orlink').onclick = e => { e.preventDefault(); call('link', 'https://openrouter.ai/keys'); };

$('hide').onclick = () => call('win:hide');
$('quit').onclick = () => call('win:quit');
$('max').onclick = () => call('win:max');
window.api.on('shown', () => { if (!$('laws').hidden) { $('q').focus(); $('q').select(); } else if (!$('ai').hidden) $('ask').focus(); });
document.onkeydown = e => {
  if (e.key === 'Escape') call('win:hide');
  if (e.ctrlKey && (e.code === 'KeyF' || e.code === 'KeyK')) { e.preventDefault(); show('laws'); $('q').select(); }
};

