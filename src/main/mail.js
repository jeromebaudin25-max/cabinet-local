'use strict';
// Envoi des factures par mail (SMTP). Les réglages, mot de passe compris,
// sont gardés dans la base chiffrée de chaque poste.
const nodemailer = require('nodemailer');

const MAIL_DEFAUT = {
  serveur: 'smtp.gmail.com',
  port: 465,
  securise: true,
  identifiant: '',
  mot_de_passe: '',
  expediteur: '',
  nom_expediteur: '',
  copie: false,
  objet: 'Votre facture n° {numero}',
  message: 'Bonjour,\n\nVeuillez trouver ci-joint votre facture n° {numero} du {date}, d\'un montant de {montant}.\n\nBien cordialement,\n{signature}',
};

function remplir(texte, v) {
  return String(texte || '').replace(/\{(\w+)\}/g, (x, k) => (v[k] != null ? v[k] : x));
}

function transport(c) {
  if (!c.serveur || !c.identifiant || !c.mot_de_passe) throw new Error("L'envoi de mails n'est pas encore réglé (Paramètres > Envoi des mails).");
  return nodemailer.createTransport({
    host: c.serveur,
    port: Number(c.port) || 465,
    secure: !!c.securise,
    auth: { user: c.identifiant, pass: c.mot_de_passe },
  });
}

async function envoyer(c, { a, objet, message, pieces = [] }) {
  if (!a || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.trim())) throw new Error('Adresse du destinataire invalide.');
  const from = c.expediteur || c.identifiant;
  const info = await transport(c).sendMail({
    from: c.nom_expediteur ? { name: c.nom_expediteur, address: from } : from,
    to: a.trim(),
    bcc: c.copie ? from : undefined,
    subject: objet,
    text: message,
    attachments: pieces,
  });
  return { id: info.messageId, acceptes: info.accepted };
}

module.exports = { MAIL_DEFAUT, remplir, envoyer, transport };
