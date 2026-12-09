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

async function init() {
  if (config.databaseUrl) {
    const { Pool } = require('pg');
    const local = /localhost|127\.0\.0\.1/.test(config.databaseUrl);
    const pool = new Pool({ connectionString: config.databaseUrl, ssl: local ? false : { rejectUnauthorized: false }, max: 8 });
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

module.exports = { init, query, one, many };
