/** Test de bout en bout : démarre l'API sur une base en mémoire et déroule tous les parcours. */
process.env.PGLITE_DIR = ':memory:';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || '';
process.env.PORT = '0';
process.env.REMINDERS = 'off';
process.env.ADMIN_EMAIL = 'admin@test.medcare';
process.env.ADMIN_PASSWORD = 'AdminTest12345';
process.env.REMINDERS = 'off';
const assert = require('assert');
const { start } = require('../src/server');
const { sendReminders } = require('../src/services/reminders');
const { config } = require('../src/config');

let base;
const call = async (method, path, { token, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch {}
  return { status: r.status, data };
};
const notifs = async (t) => (await call('GET', '/api/notifications', { token: t })).data;
const ofType = (d, ty) => d.items.filter((i) => i.type === ty);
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
  console.log('Vérification des médecins par documents');
  const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('1 0 obj<<>>endobj\n%%EOF')]);
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const b64 = (b) => b.toString('base64');
  const up = (t, docType, fileName, buf) => call('POST', '/api/doctors/me/documents', { token: t, body: { docType, fileName, dataBase64: typeof buf === 'string' ? buf : b64(buf) } });
  const verif = (t) => call('GET', '/api/doctors/me/verification', { token: t });
  const submit = (t, consent = true) => call('POST', '/api/doctors/me/submit', { token: t, body: { consent } });

  const listA = (await call('GET', '/api/doctors', { token: A })).data;
  const dId = listA.find((d) => d.license_number === 'ORD-1').id, gId = listA.find((d) => d.license_number === 'ORD-2').id;
  ok('admin voit 2 médecins au dossier incomplet, non validés', listA.length === 2 && listA.every((d) => d.verified === false && d.verification_status === 'incomplete' && d.docs_count === 0));
  ok('nouveau médecin : statut « incomplete »', (await verif(D)).data.status === 'incomplete');
  ok("un patient n'a pas d'espace de vérification", (await verif(P)).status === 403);
  ok('soumission refusée sans documents', (await submit(D)).status === 400);
  ok('approbation impossible sur un dossier incomplet', (await call('PUT', `/api/doctors/${gId}/review`, { token: A, body: { decision: 'approve' } })).status === 409);
  ok('faux PDF (simple texte) refusé', (await up(D, 'diploma', 'faux.pdf', Buffer.from('ceci est du texte'))).status === 400);
  ok('exécutable renommé en .pdf refusé', (await up(D, 'diploma', 'virus.pdf', Buffer.from('MZ\x90\x00\x03\x00\x00\x00'))).status === 400);
  ok('fichier de plus de 5 Mo refusé (413)', (await up(D, 'diploma', 'gros.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024 + 10)]))).status === 413);
  ok('type de document inconnu refusé', (await up(D, 'selfie', 'x.pdf', PDF)).status === 400);
  const u1 = await up(D, 'ordre_card', 'carte ordre.pdf', PDF);
  ok("envoi de la carte de l'Ordre (PDF reconnu par son contenu)", u1.status === 201 && u1.data.mime_type === 'application/pdf' && u1.data.content === undefined);
  ok('envoi du diplôme (PNG)', (await up(D, 'diploma', 'diplome.png', PNG)).status === 201);
  ok("envoi de la pièce d'identité (JPEG)", (await up(D, 'id_card', 'cni.jpg', JPG)).status === 201);
  ok('un nouveau fichier du même type remplace l\'ancien', (await up(D, 'id_card', 'cni-2.jpg', JPG)).status === 201 && (await verif(D)).data.documents.length === 3);
  ok('envoi refusé sans consentement', (await submit(D, false)).status === 400);
  ok('dossier complet envoyé → en cours d\'examen', (await submit(D)).data.status === 'pending');
  ok('dossier verrouillé : ajout refusé', (await up(D, 'other', 'autre.pdf', PDF)).status === 409);
  ok('dossier verrouillé : suppression refusée', (await call('DELETE', `/api/doctors/me/documents/${u1.data.id}`, { token: D })).status === 409);
  ok("médecin non validé toujours invisible des patients", (await call('GET', '/api/doctors', { token: P })).data.length === 0);
  ok('statistiques : 1 dossier à examiner', (await call('GET', '/api/dashboard/stats', { token: A })).data.pendingDoctors === 1);

  const det = await call('GET', `/api/doctors/${dId}/verification`, { token: A });
  ok('admin consulte le dossier (3 documents, n° d\'ordre)', det.status === 200 && det.data.documents.length === 3 && det.data.doctor.license_number === 'ORD-1');
  ok('un patient ne peut pas consulter un dossier', (await call('GET', `/api/doctors/${dId}/verification`, { token: P })).status === 403);
  ok('un autre médecin non plus', (await call('GET', `/api/doctors/${dId}/verification`, { token: G })).status === 403);
  const docA = det.data.documents.find((d) => d.doc_type === 'ordre_card'), docB = det.data.documents.find((d) => d.doc_type === 'diploma');
  const link = await call('GET', `/api/doctors/documents/${docA.id}/link`, { token: A });
  const fileRes = await fetch(base + '/api' + link.data.path);
  const fileBytes = Buffer.from(await fileRes.arrayBuffer());
  ok('lien temporaire : le document s\'ouvre avec le bon type', fileRes.status === 200 && fileRes.headers.get('content-type') === 'application/pdf' && fileBytes.slice(0, 5).toString() === '%PDF-' && fileRes.headers.get('cache-control').includes('no-store'));
  ok('lien falsifié refusé', (await fetch(base + `/api/doctors/documents/${docA.id}/file?t=abc`)).status === 401);
  ok('lien d\'un document inutilisable sur un autre', (await fetch(base + `/api/doctors/documents/${docB.id}/file?t=${link.data.path.split('t=')[1]}`)).status === 403);
  ok('le médecin propriétaire peut rouvrir son document', (await call('GET', `/api/doctors/documents/${docA.id}/link`, { token: D })).status === 200);
  ok('un autre médecin ne peut pas obtenir de lien', (await call('GET', `/api/doctors/documents/${docA.id}/link`, { token: G })).status === 403);
  ok('un patient ne peut pas obtenir de lien', (await call('GET', `/api/doctors/documents/${docA.id}/link`, { token: P })).status === 403);

  ok('un patient ne peut pas examiner un dossier', (await call('PUT', `/api/doctors/${dId}/review`, { token: P, body: { decision: 'approve' } })).status === 403);
  ok('refus sans motif impossible', (await call('PUT', `/api/doctors/${dId}/review`, { token: A, body: { decision: 'reject' } })).status === 400);
  ok('refus avec motif', (await call('PUT', `/api/doctors/${dId}/review`, { token: A, body: { decision: 'reject', note: 'Diplôme illisible, merci de renvoyer un scan net.' } })).data.status === 'rejected');
  const rej = await verif(D);
  ok('le médecin voit le motif du refus', rej.data.status === 'rejected' && /illisible/.test(rej.data.note));
  ok('le médecin est notifié du refus avec le motif', ofType(await notifs(D), 'doctor_rejected').some((x) => /illisible/.test(x.body)));
  ok('dossier à nouveau modifiable : remplacement du diplôme', (await up(D, 'diploma', 'diplome-net.jpg', JPG)).status === 201);
  ok('nouvel envoi du dossier corrigé', (await submit(D)).data.status === 'pending');

  ok("doublon de numéro d'ordre refusé (insensible à la casse)", (await mk({ name: 'Faux Paul', email: 'faux@test.fr', password: 'password123', role: 'doctor', specialization: 'Cardiologie', licenseNumber: 'ord-1' })).status === 409);

  ok('approbation du dossier de D', (await call('PUT', `/api/doctors/${dId}/review`, { token: A, body: { decision: 'approve' } })).data.status === 'approved');
  ok('approuver deux fois impossible', (await call('PUT', `/api/doctors/${dId}/review`, { token: A, body: { decision: 'approve' } })).status === 409);
  await up(G, 'ordre_card', 'ordre.pdf', PDF); await up(G, 'diploma', 'diplome.pdf', PDF); await up(G, 'id_card', 'id.png', PNG);
  await submit(G);
  ok('approbation du dossier de G', (await call('PUT', `/api/doctors/${gId}/review`, { token: A, body: { decision: 'approve' } })).data.status === 'approved');
  ok('médecins validés visibles par les patients', (await call('GET', '/api/doctors', { token: P })).data.length === 2);
  ok('suspension sans motif impossible', (await call('PUT', `/api/doctors/${gId}/review`, { token: A, body: { decision: 'suspend' } })).status === 400);
  ok('suspension : le médecin disparaît des patients', (await call('PUT', `/api/doctors/${gId}/review`, { token: A, body: { decision: 'suspend', note: 'Vérification complémentaire' } })).status === 200 && (await call('GET', '/api/doctors', { token: P })).data.length === 1);
  ok('un médecin suspendu ne peut plus modifier son dossier', (await up(G, 'other', 'x.pdf', PDF)).status === 409);
  ok('réintégration après suspension', (await call('PUT', `/api/doctors/${gId}/review`, { token: A, body: { decision: 'approve' } })).status === 200 && (await call('GET', '/api/doctors', { token: P })).data.length === 2);

  console.log('Notifications');
  const aN = await notifs(A);
  ok('admin alerté de chaque dossier envoyé (D deux fois, G une fois)', ofType(aN, 'doctor_pending').length === 3 && aN.unread >= 3);
  ok('médecin averti de la validation de son profil', ofType(await notifs(D), 'doctor_verified').length === 1);
  ok('patient sans notification au départ', (await notifs(P)).unread === 0);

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
  const dN0 = await notifs(D), gN0 = await notifs(G);
  const medN = ofType(dN0, 'appointment_new').length + ofType(gN0, 'appointment_new').length;
  ok('médecin alerté du nouveau rendez-vous (avec le nom du patient)', medN === 1 && [...ofType(dN0, 'appointment_new'), ...ofType(gN0, 'appointment_new')][0].body.includes('Awa Patient'));
  ok('patient reçoit la confirmation', ofType(await notifs(P), 'appointment_confirmed').length === 1);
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
  await call('POST', `/api/consultations/${apptId}/messages`, { token: P, body: { text: 'Un deuxième message' } });
  const docN = await notifs(docToken);
  ok('un seul avis « message » non lu par rendez-vous (pas de spam)', ofType(docN, 'message').filter((i) => !i.read).length === 1);
  ok('le patient est averti de la réponse du médecin', ofType(await notifs(P), 'message').length === 1);
  ok('tiers exclu du chat', (await call('GET', `/api/consultations/${apptId}/messages`, { token: P2 })).status === 403);
  const room = await call('GET', `/api/consultations/${apptId}/room`, { token: P });
  const room2 = await call('GET', `/api/consultations/${apptId}/room`, { token: docToken });
  ok('salle vidéo identique pour les deux et non devinable', room.data.url === room2.data.url && /medcare-[0-9a-f]{24}$/.test(room.data.url));

  console.log('Dossier médical et facturation');
  const rec = await call('POST', '/api/medical-records', { token: docToken, body: { patientId: me.data.profile.id, diagnosis: 'Paludisme simple', notes: 'Repos', followUpDate: '2030-01-10', prescriptions: [{ medicationName: 'Artéméther', dosage: '80mg', frequency: '2x/jour', duration: '3 jours' }, { medicationName: '' }] } });
  ok('médecin crée diagnostic + ordonnance', rec.status === 201);
  const pN = await notifs(P);
  ok("patient averti : ordonnance disponible", ofType(pN, 'prescription').length === 1 && ofType(pN, 'prescription')[0].body.includes('1 médicament'));
  const myRecs = await call('GET', `/api/medical-records/patient/${me.data.profile.id}`, { token: P });
  ok('patient lit son dossier (1 ordonnance valide)', myRecs.data.length === 1 && myRecs.data[0].prescriptions.length === 1 && myRecs.data[0].doctor_name);
  ok('autre patient ne lit pas ce dossier', (await call('GET', `/api/medical-records/patient/${me.data.profile.id}`, { token: P2 })).status === 403);
  const otherDoc = docToken === D ? G : D;
  ok('médecin sans lien avec le patient refusé', (await call('GET', `/api/medical-records/patient/${me.data.profile.id}`, { token: otherDoc })).status === 403);
  ok('médecin ne voit que ses patients', (await call('GET', '/api/patients', { token: docToken })).data.length === 1 && (await call('GET', '/api/patients', { token: otherDoc })).data.length === 0);

  const inv = await call('POST', '/api/invoices', { token: docToken, body: { patientId: me.data.profile.id, consultationFee: '12000', medicationCost: '3000', labTestCost: '0', discount: '1000' } });
  ok('total facture calculé par le serveur (14000)', inv.status === 201 && inv.data.total_amount === 14000);
  ok('patient averti de la nouvelle facture', ofType(await notifs(P), 'invoice_new').length === 1);
  ok('patient voit sa facture', (await call('GET', `/api/invoices/patient/${me.data.profile.id}`, { token: P })).data.length === 1);
  ok('patient ne peut pas marquer payée', (await call('PUT', `/api/invoices/${inv.data.id}/status`, { token: P, body: { status: 'payee' } })).status === 403);
  ok('admin marque payée', (await call('PUT', `/api/invoices/${inv.data.id}/status`, { token: A, body: { status: 'payee' } })).status === 200);
  ok('patient averti du paiement', ofType(await notifs(P), 'invoice_paid').length === 1);
  const stats = await call('GET', '/api/dashboard/stats', { token: A });
  ok('statistiques admin', stats.data.totalPatients === 2 && stats.data.totalDoctors === 2 && stats.data.totalAppointments === 1 && stats.data.totalRevenue === 14000);
  ok('stats interdites aux patients', (await call('GET', '/api/dashboard/stats', { token: P })).status === 403);

  console.log('Gestion des notifications et rappels');
  const before = await notifs(P);
  ok('compteur de non lues cohérent', (await call('GET', '/api/notifications/unread-count', { token: P })).data.unread === before.unread && before.unread >= 4);
  const first = before.items[0];
  ok("un autre utilisateur ne peut pas marquer la notification d'autrui", (await call('PUT', `/api/notifications/${first.id}/read`, { token: P2 })).status === 404);
  const one = await call('PUT', `/api/notifications/${first.id}/read`, { token: P });
  ok('marquer une notification comme lue', one.status === 200 && one.data.unread === before.unread - 1);
  ok('tout marquer comme lu', (await call('PUT', '/api/notifications/read-all', { token: P })).data.unread === 0);
  ok('notifications protégées sans jeton', (await call('GET', '/api/notifications')).status === 401);
  const appt = (await call('GET', '/api/appointments/mine', { token: P })).data[0];
  const [yy, mo, dd] = appt.appointment_date.split('-').map(Number), [hh, mi] = appt.appointment_time.split(':').map(Number);
  const startUtc = Date.UTC(yy, mo - 1, dd, hh, mi) - config.tzOffsetMin * 60000;
  ok('aucun rappel à 3 h du rendez-vous', (await sendReminders(new Date(startUtc - 180 * 60000))) === 0);
  ok('rappel au patient ET au médecin 45 min avant', (await sendReminders(new Date(startUtc - 45 * 60000))) === 2);
  ok('un seul rappel par personne (pas de doublon)', (await sendReminders(new Date(startUtc - 40 * 60000))) === 0);
  ok('rappel visible dans la liste du patient', ofType(await notifs(P), 'reminder').length === 1);
  ok('aucun rappel après le début du rendez-vous', (await sendReminders(new Date(startUtc + 5 * 60000))) === 0);

  console.log('Annulation');
  ok('un patient ne peut pas confirmer/terminer', (await call('PUT', `/api/appointments/${apptId}/status`, { token: P, body: { status: 'termine' } })).status === 403);
  ok('le patient peut annuler', (await call('PUT', `/api/appointments/${apptId}/status`, { token: P, body: { status: 'annule' } })).status === 200);
  ok('médecin alerté de l\'annulation, pas le patient lui-même', ofType(await notifs(docToken), 'appointment_cancelled').length === 1 && ofType(await notifs(P), 'appointment_cancelled').length === 0);
  ok('chat fermé après annulation', (await call('GET', `/api/consultations/${apptId}/messages`, { token: P })).status === 409);
  ok('créneau libéré, réservable par un autre', (await call('POST', '/api/appointments', { token: P2, body: { doctorId: doctor.id, date: slot.date, time: slot.time } })).status === 201);

  console.log(`\n${n} vérifications réussies.`);
  server.close(); process.exit(0);
})().catch((e) => { console.error('\nÉCHEC :', e.message); process.exit(1); });
