/**
 * Accès base de données.
 *  - Production : PostgreSQL via DATABASE_URL (Neon, Supabase, Render…)
 *  - Local (sans DATABASE_URL) : PostgreSQL embarqué (PGlite) stocké dans ./data — rien à installer.
 * Les deux parlent le même SQL : ce que vous testez en local est ce qui tourne en ligne.
 */
const fs = require('fs');
const path = require('path');
const { config } = require('./config');

let impl;

/**
 * Connexion sécurisée (SSL) à la base distante.
 *  - L'adresse peut contenir « ?sslmode=require » (Aiven, Supabase, Neon…) : on la retire pour décider nous-mêmes,
 *    sinon la bibliothèque impose une vérification stricte du certificat, que refuse un fournisseur qui signe
 *    lui-même ses certificats (cas d'Aiven : « self-signed certificate »).
 *  - Par défaut : connexion CHIFFRÉE, sans vérifier l'identité du serveur (suffisant pour démarrer).
 *  - Plus sûr : collez le certificat d'autorité du fournisseur dans DATABASE_CA (texte PEM, ou PEM encodé en base64) :
 *    la connexion est alors chiffrée ET le serveur est authentifié.
 */
function connectionSettings(rawUrl) {
  let url = rawUrl;
  let sslmode = null;
  let host = '';
  try {
    const u = new URL(rawUrl);
    host = u.hostname;
    sslmode = u.searchParams.get('sslmode');
    ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat'].forEach((k) => u.searchParams.delete(k));
    url = u.toString();
  } catch { /* adresse inhabituelle : on la transmet telle quelle */ }
  const local = /^(localhost|127\.0\.0\.1)$/.test(host) || (!host && /localhost|127\.0\.0\.1/.test(rawUrl));

  let ssl;
  if (local || sslmode === 'disable') ssl = false;
  else if (process.env.DATABASE_CA) {
    let ca = process.env.DATABASE_CA.trim();
    if (!ca.includes('BEGIN CERTIFICATE')) ca = Buffer.from(ca, 'base64').toString('utf8');
    ssl = { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true };
  } else ssl = { rejectUnauthorized: false };
  return { connectionString: url, ssl };
}

async function init() {
  if (config.databaseUrl) {
    const { Pool } = require('pg');
    // Les offres gratuites limitent le nombre de connexions (Aiven : 20) : réserve modeste, réglable
    const pool = new Pool({ ...connectionSettings(config.databaseUrl), max: Number(process.env.DB_POOL_MAX) || 5 });
    impl = { query: (sql, p) => pool.query(sql, p), exec: (sql) => pool.query(sql), kind: 'postgres' };
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR || path.join(__dirname, '..', 'data', 'pglite');
    if (dir !== ':memory:') fs.mkdirSync(path.dirname(dir), { recursive: true });
    const lite = new PGlite(dir === ':memory:' ? undefined : dir);
    await lite.waitReady;
    impl = { query: (sql, p) => lite.query(sql, p), exec: (sql) => lite.exec(sql), kind: 'pglite' };
  }
  await impl.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  return impl.kind;
}

const query = (sql, params = []) => impl.query(sql, params);
const one = async (sql, params) => (await query(sql, params)).rows[0] || null;
const many = async (sql, params) => (await query(sql, params)).rows;

module.exports = { init, query, one, many, connectionSettings };
