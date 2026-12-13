const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { config, assertProductionConfig } = require('./config');
const db = require('./db');
const { startReminderJob } = require('./services/reminders');

assertProductionConfig();

const app = express();
app.set('trust proxy', 1); // derrière le proxy de l'hébergeur (IP réelle pour la limitation de débit)
app.use(helmet());
// L'envoi de documents (base64, 5 Mo max) a sa propre limite ; tout le reste reste limité à 100 Ko
app.use('/api/doctors/me/documents', express.json({ limit: '8mb' }));
app.use(express.json({ limit: '100kb' }));

// CORS : l'application mobile n'envoie pas d'origine (autorisée) ; les navigateurs doivent figurer dans CORS_ORIGINS
app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true);
    // Tests en local : localhost et réseau Wi-Fi domestique (ex. ouvrir le site depuis un téléphone). Jamais en production.
    if (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin)) return cb(null, true);
    cb(null, config.corsOrigins.includes(origin));
  },
}));

const limiter = (windowMin, max) => rateLimit({ windowMs: windowMin * 60000, max, standardHeaders: true, legacyHeaders: false, message: { message: 'Trop de requêtes, réessayez dans quelques minutes.' } });
app.use('/api', limiter(15, 600));
app.use('/api/auth/login', limiter(15, 20));
app.use('/api/auth/register', limiter(60, 20));
app.use('/api/ai', limiter(60, 30));
app.use('/api/doctors/me/documents', limiter(60, 40));

app.get('/', (_req, res) => res.json({ name: 'Medcare API', status: 'ok' }));
app.get('/health', (_req, res) => res.json({ status: 'ok' })); // ne dépend pas de la base : l'hébergeur ne redémarre pas le serveur si la base dort
app.get('/health/db', async (_req, res) => {
  try { await db.query('SELECT 1'); res.json({ status: 'ok', db: 'ok' }); }
  catch (e) { res.status(503).json({ status: 'degraded', db: 'indisponible', hint: explainDbError(e) }); }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/doctors', require('./routes/doctors'));
app.use('/api/patients', require('./routes/patients'));
app.use('/api/appointments', require('./routes/appointments'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/medical-records', require('./routes/medical'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/consultations', require('./routes/consultations'));
app.use('/api/notifications', require('./routes/notifications'));

app.use((_req, res) => res.status(404).json({ message: 'Route introuvable.' }));
app.use((err, _req, res, _next) => {
  if (err.userFacing) return res.status(err.status).json({ message: err.message });
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Fichier trop volumineux (5 Mo maximum).' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Requête invalide.' });
  console.error('[erreur]', err);
  res.status(500).json({ message: 'Erreur interne du serveur.' }); // jamais de détail technique côté client
});

/** Crée le compte administrateur défini dans les variables d'environnement s'il n'existe pas. */
async function ensureAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  if (config.adminPassword.length < 10) return console.warn('ADMIN_PASSWORD trop court (10 caractères minimum) : administrateur non créé.');
  if (await db.one('SELECT 1 AS x FROM users WHERE LOWER(email) = $1', [config.adminEmail])) return;
  await db.query('INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)', ['Administrateur', config.adminEmail, await bcrypt.hash(config.adminPassword, 10), 'admin']);
  console.log('Compte administrateur créé :', config.adminEmail);
}

/** Traduit les erreurs de connexion les plus fréquentes en conseil clair (visible dans les Logs de Render). */
function explainDbError(e) {
  const m = `${e.code || ''} ${e.message || ''}`;
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return "Adresse de la base introuvable : vérifiez DATABASE_URL (nom d'hôte).";
  if (/ECONNREFUSED|ETIMEDOUT|ECONNRESET|57P0|terminated|timeout/i.test(m)) return "La base ne répond pas. Chez Aiven (offre gratuite), le service s'éteint après une période d'inactivité : rallumez-le depuis la console Aiven (« Power on »), attendez 1 à 2 minutes, puis relancez.";
  if (/28P01|password authentication/i.test(m)) return 'Mot de passe refusé : vérifiez le mot de passe dans DATABASE_URL (caractères spéciaux à encoder).';
  if (/SELF_SIGNED|certificate|CERT_/i.test(m)) return "Certificat refusé : retirez DATABASE_CA, ou collez le bon certificat d'autorité du fournisseur.";
  if (/too many connections|53300/i.test(m)) return 'Trop de connexions ouvertes : baissez DB_POOL_MAX (ex. 3).';
  return null;
}

async function start() {
  const kind = await db.init();
  await ensureAdmin();
  if (process.env.REMINDERS !== 'off') startReminderJob();
  return app.listen(config.port, () => console.log(`Medcare API prête sur le port ${config.port} (base : ${kind})`));
}

if (require.main === module) {
  start().catch((e) => {
    console.error('Démarrage impossible :', e.message);
    const hint = explainDbError(e);
    if (hint) console.error('Conseil :', hint);
    process.exit(1);
  });
}
module.exports = { app, start };
