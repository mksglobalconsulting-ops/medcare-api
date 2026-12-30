/**
 * VALIDATION DES DOCUMENTS ENVOYÉS (diplôme, carte de l'Ordre, pièce d'identité)
 * - On ne fait JAMAIS confiance au type annoncé par le client : le format est reconnu par le contenu du fichier.
 * - Formats acceptés : PDF, JPEG, PNG. Taille maximale : 5 Mo.
 */
const MAX_BYTES = 5 * 1024 * 1024;

const DOC_TYPES = {
  ordre_card: "Carte ou attestation d'inscription à l'Ordre des médecins",
  diploma: 'Diplôme de docteur en médecine',
  id_card: "Pièce d'identité",
  other: 'Autre document justificatif',
};
const REQUIRED = ['ordre_card', 'diploma', 'id_card'];
const MAX_DOCS = 8;
const MAX_OTHER = 3;

const userError = (status, message) => Object.assign(new Error(message), { status, userFacing: true });

function sniff(buf) {
  if (buf.length >= 5 && buf.slice(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

const safeName = (n) => String(n || 'document').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120) || 'document';

/** Décode et contrôle un fichier reçu en base64. Lève une erreur « côté utilisateur » si invalide. */
function decodeUpload({ fileName, dataBase64 }) {
  if (typeof dataBase64 !== 'string' || dataBase64.length === 0) throw userError(400, 'Fichier manquant.');
  if (dataBase64.length > Math.ceil((MAX_BYTES * 4) / 3) + 16) throw userError(413, 'Fichier trop volumineux (5 Mo maximum).');
  const buf = Buffer.from(dataBase64.replace(/^data:[^,]*,/, ''), 'base64');
  if (buf.length === 0) throw userError(400, 'Fichier vide ou illisible.');
  if (buf.length > MAX_BYTES) throw userError(413, 'Fichier trop volumineux (5 Mo maximum).');
  const mime = sniff(buf);
  if (!mime) throw userError(400, 'Format non accepté : envoyez un PDF, une photo JPEG ou PNG.');
  return { name: safeName(fileName), mime, buf };
}

module.exports = { DOC_TYPES, REQUIRED, MAX_DOCS, MAX_OTHER, MAX_BYTES, decodeUpload, userError };
