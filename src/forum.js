// Окно форума: пользователь логинится сам, приложение читает открытую страницу.
'use strict';
const { BrowserWindow } = require('electron');

// Выполняется на странице форума (XenForo, IPS или любая другая страница)
const READ_PAGE = `(() => {
  const st = document.createElement('style');
  st.textContent = '.bbCodeSpoiler-content,.ipsSpoiler_contents{display:block!important;height:auto!important}.bbCodeSpoiler-button,.ipsSpoiler_header{display:none!important}';
  document.head.append(st);
  const text = e => e.innerText.trim();
  let title = '';
  const h = document.querySelector('.p-title-value, .ipsType_pageTitle, h1');
  if (h) { const c = h.cloneNode(true); c.querySelectorAll('.label, .labelLink, .label-append').forEach(x => x.remove()); title = c.textContent.trim(); }
  let body = '';
  const posts = [...document.querySelectorAll('article.message--post, article.message[data-author]')];
  if (posts.length) {
    const author = posts[0].dataset.author;
    body = posts.filter((p, i) => i === 0 || (p.dataset.author === author && (text(p).length > 500 || /статья/i.test(text(p)))))
      .map(p => p.querySelector('.message-body .bbWrapper, .bbWrapper')).filter(Boolean).map(text).join('\\n\\n');
  } else {
    const e = document.querySelector('[data-role="commentContent"], article, main') || document.body;
    body = text(e);
  }
  const threads = [...document.querySelectorAll('.structItem--thread .structItem-title a[href*="threads/"], .ipsDataItem_title a[href*="/topic/"]')]
    .filter(a => !a.classList.contains('labelLink'))
    .map(a => ({ title: a.textContent.trim(), url: a.href.replace(/\\/unread\\/?$/, '/') }));
  const next = document.querySelector('a.pageNav-jump--next, .ipsPagination_next:not(.ipsPagination_inactive) a');
  st.remove();
  return { title: title || document.title, body, url: location.href.split('#')[0], next: next && next.href,
    threads: [...new Map(threads.filter(t => t.title).map(t => [t.url, t])).values()] };
})()`;

const isWeb = u => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let win = null, hidden = false;
function protect(on) { hidden = on; if (win && !win.isDestroyed()) { win.setContentProtection(on); win.setSkipTaskbar(on); } }

function open(url, onState) {
  if (!isWeb(url)) throw new Error('Ссылка должна начинаться с https://');
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({ width: 1100, height: 760, title: 'Форум', autoHideMenuBar: true,
      webPreferences: { partition: 'persist:forum', sandbox: true, contextIsolation: true, nodeIntegration: false } });
    protect(hidden);
    win.on('restore', () => { if (hidden) { protect(false); hidden = true; protect(true); } });
    const wc = win.webContents;
    wc.setWindowOpenHandler(({ url }) => { if (isWeb(url)) wc.loadURL(url).catch(() => {}); return { action: 'deny' }; });
    wc.on('will-navigate', (e, u) => { if (!isWeb(u)) e.preventDefault(); });
    wc.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    const tell = () => onState({ open: true, url: wc.getURL(), title: wc.getTitle() });
    wc.on('did-navigate', tell); wc.on('did-navigate-in-page', tell); wc.on('page-title-updated', tell);
    win.on('closed', () => { win = null; onState({ open: false }); });
  }
  win.show();
  load(url).catch(() => {});
}

async function load(url) {
  try { await win.webContents.loadURL(url); }
  catch (e) { if (e.code !== 'ERR_ABORTED') throw new Error('Страница не открылась: ' + (e.code || e.message)); }
}

async function read() {
  if (!win || win.isDestroyed()) throw new Error('Сначала открой форум');
  return win.webContents.executeJavaScript(READ_PAGE);
}

// Темы раздела со всех его страниц
async function listThreads() {
  const all = new Map();
  let page = await read();
  const start = page.url;
  for (let i = 0; i < 20; i++) {
    page.threads.forEach(t => all.set(t.url, t));
    if (!page.next || !isWeb(page.next)) break;
    await sleep(1000);
    await load(page.next);
    page = await read();
  }
  if (page.url !== start) await load(start);
  return [...all.values()];
}

async function fetchThread(url) {
  if (!isWeb(url)) throw new Error('Неверная ссылка');
  if (!win || win.isDestroyed()) throw new Error('Окно форума закрыто');
  await load(url);
  await sleep(1200); // пауза, чтобы не нагружать форум
  return read();
}

module.exports = { protect, open, read, listThreads, fetchThread };
