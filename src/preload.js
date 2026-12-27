'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Electron préfixe les erreurs ("Error invoking remote method…") : on garde le message utile.
async function call(channel, ...args) {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (e) {
    const msg = String(e && e.message ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    throw new Error(msg);
  }
}

contextBridge.exposeInMainWorld('cab', {
  state: () => call('app:state'),
  create: (pwd) => call('app:create', pwd),
  unlock: (pwd) => call('app:unlock', pwd),
  changePassword: (oldPwd, newPwd) => call('app:changePassword', oldPwd, newPwd),
  api: (name, ...args) => call('api', name, ...args),
  backup: {
    conf: () => call('backup:conf'),
    chooseFolder: () => call('backup:chooseFolder'),
    setConf: (c) => call('backup:setConf', c),
    now: () => call('backup:now'),
    restore: (pwd) => call('backup:restore', pwd),
    openFolder: () => call('backup:openFolder'),
    onDone: (cb) => {
      ipcRenderer.removeAllListeners('backup:done');
      ipcRenderer.on('backup:done', (_e, r) => cb(r));
    },
  },
  import: {
    choose: () => call('import:choose'),
    run: (opts) => call('import:run', opts),
    onProgress: (cb) => {
      ipcRenderer.removeAllListeners('import:progress');
      ipcRenderer.on('import:progress', (_e, step) => cb(step));
    },
  },
  factures: {
    exporter: (opts) => call('factures:export', opts),
    ouvrir: (id) => call('factures:ouvrir', id),
    openFolder: (d) => call('factures:openFolder', d),
    enregistrer: (id, opts) => call('factures:enregistrer', id, opts),
    envoyer: (id, m) => call('factures:envoyer', id, m),
  },
  mail: {
    conf: () => call('mail:conf'),
    setConf: (c) => call('mail:setConf', c),
    tester: (a) => call('mail:tester', a),
    brouillon: (id) => call('mail:brouillon', id),
  },
  impression: {
    conf: () => call('impression:conf'),
    setConf: (c) => call('impression:setConf', c),
    chooseDossier: () => call('impression:chooseDossier'),
    apercu: (m) => call('impression:apercu', m),
    setPrefixe: (p) => call('impression:setPrefixe', p),
  },
  chooseImage: () => call('file:chooseImage'),
});
