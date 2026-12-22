'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { createHandlers } = require('./handlers');
const { setupUpdates } = require('./updates');

let win = null;
let closing = false;

const ui = {
  async chooseFolder(title, defaultPath) {
    const r = await dialog.showOpenDialog(win, { title, defaultPath: defaultPath || undefined, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0] || null;
  },
  async chooseFile(title, defaultPath, filters) {
    const r = await dialog.showOpenDialog(win, { title, defaultPath: defaultPath || undefined, filters, properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0] || null;
  },
  async chooseFiles(title, filters) {
    const r = await dialog.showOpenDialog(win, { title, filters, properties: ['openFile', 'multiSelections'] });
    return r.canceled ? null : r.filePaths;
  },
  openPath(p) {
    shell.openPath(p);
  },
  /** HTML -> PDF (A4) dans une fenêtre cachée, sans JavaScript. */
  async renderPdf(html) {
    const tmp = path.join(app.getPath('temp'), `cabinet-impression-${process.pid}-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
    try {
      await w.loadFile(tmp);
      return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'none' }, preferCSSPageSize: true });
    } finally {
      w.destroy();
      fs.rmSync(tmp, { force: true });
    }
  },
  send(channel, payload) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  },
};

let app_ = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 640,
    title: 'Cabinet',
    backgroundColor: '#f6f7f9',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Les liens externes s'ouvrent dans le navigateur, jamais dans l'appli.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    closing = true;
    const err = app_.backupOnClose();
    if (err) dialog.showErrorBox('Sauvegarde', `La sauvegarde automatique a échoué : ${err.message}`);
    win.close();
  });
}

app.whenReady().then(() => {
  app_ = createHandlers({ dataDir: process.env.CABINET_DATA_DIR || app.getPath('userData'), version: app.getVersion(), ui });
  for (const [channel, fn] of Object.entries(app_.handlers)) {
    ipcMain.handle(channel, (_e, ...args) => fn(...args));
  }
  createWindow();
  // Sauvegarde programmée (22h par défaut) : vérifiée chaque minute tant que le logiciel est ouvert.
  setInterval(() => {
    const err = app_.backupScheduled();
    if (err) console.error('Sauvegarde programmée :', err);
  }, 60 * 1000);
  if (app.isPackaged) setupUpdates(() => win);
});

app.on('window-all-closed', () => {
  if (app_) app_.close();
  app.quit();
});
