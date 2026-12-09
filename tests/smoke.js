/** Test de bout en bout : démarre l'API sur une base en mémoire et déroule tous les parcours. */
process.env.PGLITE_DIR = ':memory:';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || '';
process.env.PORT = '0';
process.env.ADMIN_EMAIL = 'admin@test.medcare';
process.env.ADMIN_PASSWORD = 'AdminTest12345';
const assert = require('assert');
const { start } = require('../src/server');

let base;
const call = async (method, path, { token, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch {}
  return { status: r.status, data };
};
let n = 0;
const ok = (label, cond) => { assert.ok(cond, label); n++; console.log('  ✓', label); };

(async () => {
  const server = await start();
  base = `http://127.0.0.1:${server.address().port}`;

  console.log('Sécurité et comptes');
  ok('health', (await call('GET', '/health')).data.status === 'ok');
  ok('inscription admin refusée', (await call('POST', '/api/auth/register', { body: { name: 'X', email: 'x@x.fr', password: 'password123', role: 'admin' } })).status === 403);
  ok('mot de passe court refusé', (await call('POST', '/api/auth/register', { body: { name: 'X', email: 'x@x.fr', password: '123', role: 'patient' } })).status === 400);
  ok('route protégée sans jeton → 401', (await call('GET', '/api/appointments/mine')).status === 401);

  const mk = (b) => call('POST', '/api/auth/register', { body: b });
  const pat = await mk({ name: 'Awa Patient', email: 'awa@test.fr', password: 'password123', role: 'patient', age: '30', gender: 'Femme' });
  const pat2 = await mk({ name: 'Boubakari Patient', email: 'bou@test.fr', password: 'password123', role: 'patient', age: '40', gender: 'Homme' });
  const doc = await mk({ name: 'Paul Cardio', email: 'paul@test.fr', password: 'password123', role: 'doctor', specialization: 'Cardiologie', licenseNumber: 'ORD-1', consultationFee: '12000', experienceYears: '10' });
  const gen = await mk({ name: 'Aminatou Generaliste', email: 'ami@test.fr', password: 'password123', role: 'doctor', specialization: 'Médecine générale', licenseNumber: 'ORD-2', consultationFee: '5000' });
  ok('inscriptions patient + médecin', [pat, pat2, doc, gen].every((r) => r.status === 201 && r.data.token));
  ok('doublon email → 409', (await mk({ name: 'Awa', email: 'AWA@test.fr', password: 'password123', role: 'patient' })).status === 409);
  ok('mauvais mot de passe → 401', (await call('POST', '/api/auth/login', { body: { email: 'awa@test.fr', password: 'nope' } })).status === 401);

  const P = pat.data.token, P2 = pat2.data.token, D = doc.data.token, G = gen.data.token;
  ok('médecin non vérifié invisible', (await call('GET', '/api/doctors', { token: P })).data.length === 0);

  console.log('Administration');
  const admin = await call('POST', '/api/auth/login', { body: { email: 'admin@test.medcare', password: 'AdminTest12345' } });
  const A = admin.data.token;
  ok('connexion admin', admin.status === 200 && admin.data.user.role === 'admin');
  const all = await call('GET', '/api/doctors', { token: A });
  ok('admin voit les médecins en attente', all.data.length === 2 && all.data.every((d) => d.verified === false));
  ok('patient ne peut pas valider', (await call('PUT', `/api/doctors/${all.data[0].id}/verify`, { token: P })).status === 403);
  for (const d of all.data) await call('PUT', `/api/doctors/${d.id}/verify`, { token: A });
  ok('médecins vérifiés visibles par les patients', (await call('GET', '/api/doctors', { token: P })).data.length === 2);

  console.log('Orientation IA et réservation');
  const me = await call('GET', '/api/auth/me', { token: P });
  ok('/auth/me renvoie le profil patient', me.data.profile?.id > 0 && me.data.user.age === 30);
  const tri = await call('POST', '/api/ai/triage', { token: P, body: { symptoms: "J'ai de la fièvre et des maux de tête depuis hier", duration: "Aujourd'hui" } });
  ok('triage → spécialité + médecins + créneaux', tri.status === 200 && tri.data.specialty && tri.data.doctors.length > 0 && tri.data.doctors[0].slots.length > 0);
  const urg = await call('POST', '/api/ai/triage', { token: P, body: { symptoms: "J'ai une douleur dans la poitrine et du mal à respirer" } });
  ok('urgence vitale → aucun médecin proposé', urg.data.emergency === true && urg.data.doctors.length === 0);
  ok('triage réservé aux patients', (await call('POST', '/api/ai/triage', { token: D, body: { symptoms: 'fièvre depuis hier' } })).status === 403);

  const doctor = tri.data.doctors[0], slot = doctor.slots[0];
  const book = await call('POST', '/api/appointments', { token: P, body: { doctorId: doctor.id, date: slot.date, time: slot.time, mode: 'chat', triageId: tri.data.triageId, reason: tri.data.summary } });
  ok('réservation depuis le triage', book.status === 201);
  ok('même créneau pour un autre patient → 409', (await call('POST', '/api/appointments', { token: P2, body: { doctorId: doctor.id, date: slot.date, time: slot.time } })).status === 409);
  ok('créneau dans le passé refusé', (await call('POST', '/api/appointments', { token: P2, body: { doctorId: doctor.id, date: '2020-01-06', time: '10:00' } })).status === 400);
  ok('hors horaires refusé', (await call('POST', '/api/appointments', { token: P2, body: { doctorId: doctor.id, date: slot.date, time: '03:00' } })).status === 400);
  const tri2 = await call('POST', '/api/ai/triage', { token: P, body: { symptoms: 'toujours de la fièvre' } });
  const again = tri2.data.doctors.find((d) => d.id === doctor.id);
  ok('créneau pris disparaît des propositions', !again || !again.slots.some((s) => s.date === slot.date && s.time === slot.time));

  const mineP = await call('GET', '/api/appointments/mine', { token: P });
  ok('patient voit son rendez-vous confirmé en mode chat', mineP.data.length === 1 && mineP.data[0].status === 'confirme' && mineP.data[0].mode === 'chat' && mineP.data[0].doctor_name);
  const docToken = doctor.name.includes('Paul') ? D : G;
  const mineD = await call('GET', '/api/appointments/mine', { token: docToken });
  ok('médecin voit le résumé IA du patient', mineD.data.length === 1 && mineD.data[0].reason && mineD.data[0].patient_name === 'Awa Patient');
  ok('autre patient ne voit rien', (await call('GET', '/api/appointments/mine', { token: P2 })).data.length === 0);
  const apptId = mineP.data[0].id;

  console.log('Chat et vidéo');
  ok('patient envoie un message', (await call('POST', `/api/consultations/${apptId}/messages`, { token: P, body: { text: 'Bonjour docteur' } })).status === 201);
  await call('POST', `/api/consultations/${apptId}/messages`, { token: docToken, body: { text: 'Bonjour, je vous écoute' } });
  const list = await call('GET', `/api/consultations/${apptId}/messages?after=0`, { token: docToken });
  ok('médecin lit les 2 messages', list.data.length === 2);
  ok('lecture incrémentale (after)', (await call('GET', `/api/consultations/${apptId}/messages?after=${list.data[0].id}`, { token: P })).data.length === 1);
  ok('tiers exclu du chat', (await call('GET', `/api/consultations/${apptId}/messages`, { token: P2 })).status === 403);
  const room = await call('GET', `/api/consultations/${apptId}/room`, { token: P });
  const room2 = await call('GET', `/api/consultations/${apptId}/room`, { token: docToken });
  ok('salle vidéo identique pour les deux et non devinable', room.data.url === room2.data.url && /medcare-[0-9a-f]{24}$/.test(room.data.url));

  console.log('Dossier médical et facturation');
  const rec = await call('POST', '/api/medical-records', { token: docToken, body: { patientId: me.data.profile.id, diagnosis: 'Paludisme simple', notes: 'Repos', followUpDate: '2030-01-10', prescriptions: [{ medicationName: 'Artéméther', dosage: '80mg', frequency: '2x/jour', duration: '3 jours' }, { medicationName: '' }] } });
  ok('médecin crée diagnostic + ordonnance', rec.status === 201);
  const myRecs = await call('GET', `/api/medical-records/patient/${me.data.profile.id}`, { token: P });
  ok('patient lit son dossier (1 ordonnance valide)', myRecs.data.length === 1 && myRecs.data[0].prescriptions.length === 1 && myRecs.data[0].doctor_name);
  ok('autre patient ne lit pas ce dossier', (await call('GET', `/api/medical-records/patient/${me.data.profile.id}`, { token: P2 })).status === 403);
  const otherDoc = docToken === D ? G : D;
  ok('médecin sans lien avec le patient refusé', (await call('GET', `/api/medical-records/patient/${me.data.profile.id}`, { token: otherDoc })).status === 403);
  ok('médecin ne voit que ses patients', (await call('GET', '/api/patients', { token: docToken })).data.length === 1 && (await call('GET', '/api/patients', { token: otherDoc })).data.length === 0);

  const inv = await call('POST', '/api/invoices', { token: docToken, body: { patientId: me.data.profile.id, consultationFee: '12000', medicationCost: '3000', labTestCost: '0', discount: '1000' } });
  ok('total facture calculé par le serveur (14000)', inv.status === 201 && inv.data.total_amount === 14000);
  ok('patient voit sa facture', (await call('GET', `/api/invoices/patient/${me.data.profile.id}`, { token: P })).data.length === 1);
  ok('patient ne peut pas marquer payée', (await call('PUT', `/api/invoices/${inv.data.id}/status`, { token: P, body: { status: 'payee' } })).status === 403);
  ok('admin marque payée', (await call('PUT', `/api/invoices/${inv.data.id}/status`, { token: A, body: { status: 'payee' } })).status === 200);
  const stats = await call('GET', '/api/dashboard/stats', { token: A });
  ok('statistiques admin', stats.data.totalPatients === 2 && stats.data.totalDoctors === 2 && stats.data.totalAppointments === 1 && stats.data.totalRevenue === 14000);
  ok('stats interdites aux patients', (await call('GET', '/api/dashboard/stats', { token: P })).status === 403);

  console.log('Annulation');
  ok('un patient ne peut pas confirmer/terminer', (await call('PUT', `/api/appointments/${apptId}/status`, { token: P, body: { status: 'termine' } })).status === 403);
  ok('le patient peut annuler', (await call('PUT', `/api/appointments/${apptId}/status`, { token: P, body: { status: 'annule' } })).status === 200);
  ok('chat fermé après annulation', (await call('GET', `/api/consultations/${apptId}/messages`, { token: P })).status === 409);
  ok('créneau libéré, réservable par un autre', (await call('POST', '/api/appointments', { token: P2, body: { doctorId: doctor.id, date: slot.date, time: slot.time } })).status === 201);

  console.log(`\n${n} vérifications réussies.`);
  server.close(); process.exit(0);
})().catch((e) => { console.error('\nÉCHEC :', e.message); process.exit(1); });
