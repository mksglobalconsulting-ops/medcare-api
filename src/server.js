const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { config, assertProductionConfig } = require('./config');
const db = require('./db');

assertProductionConfig();

const app = express();
app.set('trust proxy', 1); // derrière le proxy de l'hébergeur (IP réelle pour la limitation de débit)
app.use(helmet());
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

app.get('/', (_req, res) => res.json({ name: 'Medcare API', status: 'ok' }));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/doctors', require('./routes/doctors'));
app.use('/api/patients', require('./routes/patients'));
app.use('/api/appointments', require('./routes/appointments'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/medical-records', require('./routes/medical'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/consultations', require('./routes/consultations'));

app.use((_req, res) => res.status(404).json({ message: 'Route introuvable.' }));
app.use((err, _req, res, _next) => {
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

async function start() {
  const kind = await db.init();
  await ensureAdmin();
  return app.listen(config.port, () => console.log(`Medcare API prête sur le port ${config.port} (base : ${kind})`));
}

if (require.main === module) start().catch((e) => { console.error('Démarrage impossible :', e); process.exit(1); });
module.exports = { app, start };
