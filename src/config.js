require('dotenv').config();

const isProd = process.env.NODE_ENV === 'production';
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

const config = {
  isProd,
  port: num(process.env.PORT, 5000),
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || '',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  triageModel: process.env.TRIAGE_MODEL || 'claude-sonnet-5-5',
  roomSecret: process.env.ROOM_SECRET || '',
  videoBaseUrl: (process.env.VIDEO_BASE_URL || 'https://meet.jit.si').replace(/\/$/, ''),
  tzOffsetMin: num(process.env.TZ_OFFSET_MIN, 60),
  workStart: num(process.env.WORK_START, 9),
  workEnd: num(process.env.WORK_END, 17),
  slotMinutes: num(process.env.SLOT_MINUTES, 30),
  workDays: (process.env.WORK_DAYS || '1,2,3,4,5,6').split(',').map(Number),
  autoConfirm: process.env.AUTO_CONFIRM !== 'false',
  autoVerifyDoctors: process.env.AUTO_VERIFY_DOCTORS === 'true',
};

// Valeurs par défaut sûres en développement uniquement
if (!isProd) {
  config.jwtSecret = config.jwtSecret || 'dev-secret-change-me-dev-secret-change-me';
  config.roomSecret = config.roomSecret || 'dev-room-secret';
}

function assertProductionConfig() {
  if (!isProd) return;
  const problems = [];
  if (!config.databaseUrl) problems.push('DATABASE_URL manquante (sans elle, les données seraient perdues à chaque redémarrage)');
  if (config.jwtSecret.length < 32) problems.push('JWT_SECRET manquant ou trop court (32 caractères minimum)');
  if (config.roomSecret.length < 16) problems.push('ROOM_SECRET manquant ou trop court (16 caractères minimum)');
  if (config.corsOrigins.length === 0) problems.push('CORS_ORIGINS vide : la version web sera bloquée');
  if (problems.length) {
    console.error('\nConfiguration incomplète :\n - ' + problems.join('\n - ') + '\n');
    process.exit(1);
  }
}

module.exports = { config, assertProductionConfig };
