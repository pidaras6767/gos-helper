'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const CALLS = ['db:get', 'db:search', 'db:paste', 'db:files', 'db:edit', 'db:delete', 'forum:open', 'forum:page', 'forum:threads', 'forum:thread',
  'set:get', 'set:save', 'ai:models', 'ai:ask', 'ai:stop', 'voice:text', 'copy', 'link', 'win:hide', 'win:max', 'win:quit'];
const EVENTS = ['ai:event', 'forum:state', 'shown', 'voice', 'cfg'];
contextBridge.exposeInMainWorld('api', {
  call: async (ch, ...a) => {
    if (!CALLS.includes(ch)) throw new Error('Неизвестная команда');
    const r = await ipcRenderer.invoke(ch, ...a);
    if (r.error) throw new Error(r.error);
    return r.ok;
  },
  on: (ch, fn) => { if (EVENTS.includes(ch)) ipcRenderer.on(ch, (_e, v) => fn(v)); },
});
