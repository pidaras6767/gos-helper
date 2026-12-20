'use strict';
const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, nativeImage, safeStorage, dialog, shell, clipboard, utilityProcess } = require('electron');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const core = require('./core'), ai = require('./ai'), forum = require('./forum');

// До версии 1.1.1 программа называлась иначе: если старая папка с ключом и законами есть, остаёмся в ней
const oldData = path.join(app.getPath('appData'), 'Zakonnik');
if (!app.commandLine.hasSwitch('user-data-dir') && fs.existsSync(path.join(oldData, 'settings.json'))) app.setPath('userData', oldData);

if (!app.requestSingleInstanceLock()) app.quit();

const file = n => path.join(app.getPath('userData'), n);
function readJson(n, def) {
  let s;
  try { s = fs.readFileSync(file(n), 'utf8'); } catch { return def; }
  try { return JSON.parse(s); } catch { fs.copyFileSync(file(n), file(n + '.broken')); return def; }
}
function writeJson(n, v) { fs.writeFileSync(file(n + '.tmp'), JSON.stringify(v)); fs.renameSync(file(n + '.tmp'), file(n)); }

const DATA = path.join(__dirname, '../data');
// Встроенной базы может не быть: тогда законы загружаются с форума самим пользователем
const SERVERS = ['Blaine', 'Chiliad', 'Downtown', 'Eclipse', 'Mirror', 'Murrieta', 'Redwood', 'Rockford', 'Другой'];
const catalog = fs.existsSync(path.join(DATA, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'))
  : { date: null, servers: SERVERS.map(name => ({ name, laws: 0, arts: 0 })) };
let builtin = [], active = [];
let win, tray, docs, settings, index, job = null, keyOk = {};
const DEFAULTS = { keys: {}, stealth: false, onTop: true, model: '', modelName: '', key: '', server: '' };

// Тема форума узнаётся по номеру: название в ссылке может меняться
const topic = u => /\/threads\/(?:[^/]*\.)?(\d+)/.exec(u || '')?.[1] || (u || '').replace(/\/+$/, '');
const mine = d => !d.server || d.server === settings.server;
function loadServer() {
  const known = catalog.servers.some(s => s.name === settings.server && s.laws);
  builtin = known ? JSON.parse(fs.readFileSync(path.join(DATA, settings.server + '.json'), 'utf8')) : [];
  rebuild();
}
// Закон, который человек сам обновил с форума, заменяет встроенный
function rebuild() {
  const own = docs.filter(mine), fresh = new Set(own.filter(d => d.url).map(d => topic(d.url)));
  active = [...builtin.filter(d => !d.url || !fresh.has(topic(d.url))), ...own];
  index = core.buildIndex(active);
}
const saveDocs = () => { writeJson('laws.json', docs); rebuild(); };
const getKey = () => { try { return settings.key ? safeStorage.decryptString(Buffer.from(settings.key, 'base64')) : ''; } catch { return ''; } };
const send = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };

// После hide() Windows сбрасывает защиту от захвата, а Electron считает её включённой.
// Поэтому показываем окно прозрачным, включаем защиту заново и только потом делаем видимым.
function reveal() {
  const veil = settings.stealth && !win.isVisible();
  if (veil) win.setOpacity(0);
  win.show();
  reprotect();
  if (veil) win.setOpacity(1);
  win.focus();
}
function reprotect() { if (settings.stealth) { win.setContentProtection(false); win.setContentProtection(true); win.setSkipTaskbar(true); } }

function toggle() {
  if (win.isVisible() && win.isFocused()) return win.hide();
  reveal(); send('shown');
}
const ACTIONS = { show: ['Alt+L', toggle], voice: ['Alt+J', startVoice], stealth: ['Alt+H', () => { setStealth(!settings.stealth); send('cfg', publicSettings()); }] };
const keyOf = n => settings.keys[n] || ACTIONS[n][0];
function bindKeys() {
  globalShortcut.unregisterAll();
  for (const n in ACTIONS) try { keyOk[n] = globalShortcut.register(keyOf(n), ACTIONS[n][1]); } catch { keyOk[n] = false; }
}

// Windows не отдаёт защищённое окно программам захвата: Discord, OBS, скриншоты
function applyStealth() {
  win.setContentProtection(settings.stealth);
  win.setSkipTaskbar(settings.stealth);
  forum.protect(settings.stealth);
}
function setStealth(on) { settings.stealth = !!on; applyStealth(); writeJson('settings.json', settings); }

// Распознавание речи. Через 3 минуты простоя процесс закрывается и освобождает память.
let ear = null, earIdle, earSeq = 0;
const waiting = new Map();
function startVoice() { if (!win.isVisible() || !win.isFocused()) reveal(); send('voice'); }
function hear(audio) {
  if (!ear) {
    const p = ear = utilityProcess.fork(path.join(__dirname, 'voice.js'));
    p.on('message', m => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) console.error('voice:', m.error); w?.(m); });
    p.on('exit', () => { if (ear === p) ear = null; for (const w of waiting.values()) w({ error: 'exit' }); waiting.clear(); });
  }
  clearTimeout(earIdle); earIdle = setTimeout(() => ear?.kill(), 180000);
  const id = ++earSeq;
  return new Promise((ok, no) => {
    waiting.set(id, m => m.error ? no(new Error('Распознавание речи не сработало. Попробуй ещё раз.')) : ok(core.fixSpeech(m.text)));
    ear.postMessage({ id, audio, dir: path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), '../models') });
  });
}
const applyTop = () => win.setAlwaysOnTop(settings.onTop, 'screen-saver');

const summary = () => ({
  docs: active.map(({ raw, arts, ...d }) => ({ ...d, own: !arts, count: index.items.filter(i => i.docId === d.id && i.num).length })),
  items: index.items.map(core.publicItem),
});
const publicSettings = () => ({ keys: Object.fromEntries(Object.keys(ACTIONS).map(n => [n, { acc: keyOf(n), ok: keyOk[n] }])), stealth: settings.stealth, onTop: settings.onTop, model: settings.model, modelName: settings.modelName, hasKey: !!getKey(), server: settings.server, catalog });

// Повторный импорт той же темы обновляет закон, а не создаёт копию
function addDoc({ title, raw, url = '' }) {
  title = String(title || '').trim().slice(0, 200) || 'Без названия';
  raw = String(raw || '').trim();
  if (raw.length < 20) throw new Error(`«${title}»: текста закона не видно. Возможно, тема закрыта без входа на форум.`);
  const old = docs.find(d => mine(d) && (url ? d.url && topic(d.url) === topic(url) : !d.url && d.title === title));
  if (old) Object.assign(old, { raw, updated: Date.now() });
  const base = url && builtin.find(d => d.url && topic(d.url) === topic(url));
  if (!old) docs.push({ id: crypto.randomUUID(), title: base ? base.title : title, abbr: base ? base.abbr : core.makeAbbr(title), url, raw, server: settings.server, updated: Date.now() });
  saveDocs();
  return { updated: !!(old || base), title, count: core.parseLaw(raw).filter(a => a.num).length };
}

// Ошибки возвращаем значением, чтобы показать человеку понятный текст
const handle = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => {
  if (e.sender !== win.webContents) return { error: 'Нет доступа' };
  try { return { ok: await fn(...a) }; } catch (err) { return { error: err.message }; }
});

handle('db:get', summary);
handle('db:search', (q, docId) => core.search(index, String(q), { docId }).map(core.publicItem));
handle('db:paste', addDoc);
handle('db:files', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Текст', extensions: ['txt', 'md'] }] });
  return r.filePaths.map(p => {
    const b = fs.readFileSync(p);
    let raw; // старые txt из Блокнота бывают в windows-1251
    try { raw = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { raw = new TextDecoder('windows-1251').decode(b); }
    return addDoc({ title: path.parse(p).name, raw });
  });
});
handle('db:edit', (id, { title, abbr }) => {
  const d = docs.find(x => x.id === id);
  if (!d) throw new Error('Закон не найден');
  d.title = String(title).trim().slice(0, 200) || d.title;
  d.abbr = String(abbr).trim().slice(0, 10);
  saveDocs();
});
handle('db:delete', id => { docs = docs.filter(d => d.id !== id); saveDocs(); });

handle('forum:open', url => forum.open(String(url).trim(), s => send('forum:state', s)));
handle('forum:page', async () => { const p = await forum.read(); return addDoc({ title: p.title, raw: p.body, url: p.url }); });
handle('forum:threads', () => forum.listThreads());
handle('forum:thread', async url => { const p = await forum.fetchThread(url); return addDoc({ title: p.title, raw: p.body, url }); });

handle('set:get', publicSettings);
handle('set:save', patch => {
  if (patch.keys) {
    const old = settings.keys, [n, acc] = Object.entries(patch.keys)[0];
    if (!ACTIONS[n]) throw new Error('Неизвестное действие');
    if (Object.keys(ACTIONS).some(x => x !== n && keyOf(x) === acc)) throw new Error('Эта клавиша уже назначена на другое действие');
    settings.keys = { ...old, [n]: acc }; bindKeys();
    if (!keyOk[n]) { settings.keys = old; bindKeys(); throw new Error('Клавиша занята другой программой или не подходит. Выбери другую.'); }
  }
  if ('stealth' in patch) setStealth(patch.stealth);
  if ('onTop' in patch) { settings.onTop = !!patch.onTop; applyTop(); }
  if ('server' in patch) {
    if (!catalog.servers.some(s => s.name === patch.server)) throw new Error('Такого сервера нет в базе');
    job?.abort(); settings.server = patch.server; loadServer();
  }
  if ('model' in patch) { settings.model = String(patch.model); settings.modelName = String(patch.modelName || patch.model); }
  if (patch.key !== undefined) {
    if (patch.key && !safeStorage.isEncryptionAvailable()) throw new Error('Windows не даёт зашифровать ключ, поэтому он не сохранён.');
    settings.key = patch.key ? safeStorage.encryptString(String(patch.key).trim()).toString('base64') : '';
  }
  writeJson('settings.json', settings);
  return publicSettings();
});
handle('ai:models', ai.models);
handle('ai:ask', async (id, question, history) => {
  job?.abort();
  const me = job = new AbortController();
  // Конец ответа идёт тем же каналом, что и текст: ответ invoke может обогнать события
  let error;
  try {
    await ai.ask({ index, question: String(question).slice(0, 4000), history, key: getKey(), model: settings.model, server: settings.server, signal: me.signal,
      emit: ev => send('ai:event', { id, ...ev }) });
  } catch (e) { if (!me.signal.aborted) error = e.message; }
  if (job === me) job = null;
  send('ai:event', { id, type: 'end', error });
});
handle('ai:stop', () => job?.abort());
handle('voice:text', audio => {
  if (!(audio instanceof Float32Array) || audio.length > 16000 * 60) throw new Error('Неверная запись');
  return hear(audio);
});
handle('copy', t => clipboard.writeText(String(t)));
handle('link', u => { if (/^https?:\/\//.test(u)) return shell.openExternal(u); });
handle('win:hide', () => win.hide());
handle('win:max', () => win.isMaximized() ? win.unmaximize() : win.maximize());
handle('win:quit', () => app.quit());

app.on('second-instance', () => { if (win) reveal(); });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());
app.whenReady().then(() => {
  docs = readJson('laws.json', []);
  settings = { ...DEFAULTS, ...readJson('settings.json', {}) };
  if (settings.hotkey) { settings.keys = { ...settings.keys, show: settings.hotkey }; delete settings.hotkey; } // из версии 1.0
  loadServer();
  const icon = nativeImage.createFromPath(path.join(__dirname, '../ui/icon.png'));
  win = new BrowserWindow({ show: false, width: 1080, height: 720, minWidth: 780, minHeight: 520, frame: false, backgroundColor: '#1a1c20', icon, title: 'GOS HELPER',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('closed', () => app.quit());
  applyTop();
  applyStealth();
  win.on('restore', reprotect);
  const own = (wc, p) => wc === win.webContents && p === 'media';
  win.webContents.session.setPermissionRequestHandler((wc, p, cb, d) => cb(own(wc, p) && !d.mediaTypes?.includes('video')));
  win.webContents.session.setPermissionCheckHandler(own);
  bindKeys();
  reveal();
  win.loadFile(path.join(__dirname, '../ui/index.html'));
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('GOS HELPER');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Открыть', click: () => reveal() }, { label: 'Выйти', click: () => app.quit() }]));
  tray.on('click', () => reveal());
});
