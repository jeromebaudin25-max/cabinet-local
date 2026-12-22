'use strict';
// Mises à jour : vérifiées au démarrage puis toutes les 6 heures sur les versions
// publiées dans GitHub. Rien n'est installé sans l'accord de l'utilisateur.
const { dialog } = require('electron');
const { autoUpdater } = require('electron-updater');

function setupUpdates(getWin) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  let busy = false;

  autoUpdater.on('update-available', async (info) => {
    if (busy) return;
    busy = true;
    const r = await dialog.showMessageBox(getWin(), {
      type: 'info',
      title: 'Mise à jour disponible',
      message: `La version ${info.version} de Cabinet est disponible.`,
      detail: 'Voulez-vous la télécharger maintenant ? Vous pourrez continuer à travailler pendant le téléchargement.',
      buttons: ['Télécharger', 'Plus tard'],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response === 0) autoUpdater.downloadUpdate().catch(fail);
    else busy = false;
  });

  autoUpdater.on('update-downloaded', async (info) => {
    const r = await dialog.showMessageBox(getWin(), {
      type: 'info',
      title: 'Mise à jour prête',
      message: `La version ${info.version} est prête à être installée.`,
      detail: 'Cabinet va se fermer (avec sa sauvegarde automatique), installer la mise à jour puis se rouvrir.',
      buttons: ['Installer et redémarrer', "À la prochaine fermeture"],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response === 0) autoUpdater.quitAndInstall(false, true);
    else autoUpdater.autoInstallOnAppQuit = true;
  });

  function fail(e) {
    busy = false;
    console.error('Mise à jour :', e);
  }
  autoUpdater.on('error', fail);

  const check = () => { if (!busy) autoUpdater.checkForUpdates().catch(fail); };
  setTimeout(check, 15 * 1000);
  setInterval(check, 6 * 3600 * 1000);
}

module.exports = { setupUpdates };
