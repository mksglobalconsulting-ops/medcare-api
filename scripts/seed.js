/**
 * Données de DÉMONSTRATION : 8 médecins (déjà vérifiés) pour tester l'orientation IA et la réservation.
 *   - En LOCAL (sans DATABASE_URL) : crée aussi un administrateur de démonstration.
 *   - Sur une base EN LIGNE (DATABASE_URL défini) : exige l'option --ok, et ne crée PAS d'administrateur.
 * Ces comptes ont un mot de passe connu : à n'utiliser que pour des tests, jamais avec de vrais patients.
 */
const bcrypt = require('bcryptjs');
const { config } = require('../src/config');
const db = require('../src/db');

const PASSWORD = 'Demo12345!';
const DOCTORS = [
  ['Aminatou Bello', 'aminatou.bello@demo.medcare', 'Médecine générale', 12, 5000],
  ['Joseph Mbarga', 'joseph.mbarga@demo.medcare', 'Médecine générale', 8, 5000],
  ['Fatima Hamadou', 'fatima.hamadou@demo.medcare', 'Pédiatrie', 10, 7000],
  ['Paul Essomba', 'paul.essomba@demo.medcare', 'Cardiologie', 15, 12000],
  ['Clarisse Ngo Bell', 'clarisse.ngobell@demo.medcare', 'Dermatologie', 9, 10000],
  ['Ibrahim Moussa', 'ibrahim.moussa@demo.medcare', 'Gastro-entérologie', 11, 10000],
  ['Estelle Tchoumi', 'estelle.tchoumi@demo.medcare', 'Gynécologie', 14, 10000],
  ['Samuel Ateba', 'samuel.ateba@demo.medcare', 'ORL', 7, 8000],
];

(async () => {
  const remote = !!config.databaseUrl;
  if (remote && !process.argv.includes('--ok')) {
    console.error('DATABASE_URL est défini : vous êtes sur une base EN LIGNE.\nPour y ajouter les médecins de démonstration, relancez avec : npm run seed -- --ok');
    process.exit(1);
  }
  console.log('Base :', await db.init());
  const hash = await bcrypt.hash(PASSWORD, 10);
  for (const [name, email, spec, exp, fee] of DOCTORS) {
    if (await db.one('SELECT 1 AS x FROM users WHERE email = $1', [email])) continue;
    const u = await db.one("INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,'doctor') RETURNING id", [name, email, hash]);
    await db.query('INSERT INTO doctors (user_id, specialization, license_number, experience_years, consultation_fee, verified, verification_status) VALUES ($1,$2,$3,$4,$5,TRUE,\'approved\')', [u.id, spec, 'DEMO-' + u.id, exp, fee]);
  }
  console.log(`${DOCTORS.length} médecins de démonstration prêts (mot de passe : ${PASSWORD}).`);
  if (!remote && !(await db.one("SELECT 1 AS x FROM users WHERE email = 'admin@demo.medcare'"))) {
    await db.query("INSERT INTO users (name,email,password_hash,role) VALUES ('Administrateur démo','admin@demo.medcare',$1,'admin')", [hash]);
    console.log(`Administrateur de démonstration (LOCAL) : admin@demo.medcare / ${PASSWORD}`);
  }
  process.exit(0);
})();
