const router = require('express').Router();
const db = require('../db');
const { auth, wrap } = require('../middleware/auth');

const parse = (r) => {
  let data = {};
  try { data = JSON.parse(r.data || '{}'); } catch { /* données illisibles : ignorées */ }
  return { id: r.id, type: r.type, title: r.title, body: r.body, data, appointment_id: r.appointment_id, read: !!r.read_at, created_at: r.created_at };
};
const unreadOf = async (userId) => (await db.one('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId])).n;

// Liste (50 dernières) + nombre de non lues
router.get('/', auth, wrap(async (req, res) => {
  const rows = await db.many('SELECT * FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [req.user.id]);
  res.json({ unread: await unreadOf(req.user.id), items: rows.map(parse) });
}));

// Léger : interrogé régulièrement par l'application pour la pastille de la cloche
router.get('/unread-count', auth, wrap(async (req, res) => {
  res.json({ unread: await unreadOf(req.user.id) });
}));

router.put('/read-all', auth, wrap(async (req, res) => {
  await db.query('UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ unread: 0 });
}));

// Chacun ne peut marquer que SES notifications
router.put('/:id/read', auth, wrap(async (req, res) => {
  const r = await db.one('UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND user_id = $2 RETURNING id', [parseInt(req.params.id, 10) || 0, req.user.id]);
  if (!r) return res.status(404).json({ message: 'Notification introuvable.' });
  res.json({ id: r.id, unread: await unreadOf(req.user.id) });
}));

module.exports = router;
