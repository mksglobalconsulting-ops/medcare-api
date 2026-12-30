const jwt = require('jsonwebtoken');
const { config } = require('../config');
const db = require('../db');

/** Vérifie le jeton et recharge l'utilisateur (un compte supprimé perd immédiatement l'accès). */
async function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'Authentification requise.' });
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await db.one('SELECT id, name, email, role, phone FROM users WHERE id = $1', [payload.id]);
    if (!user) return res.status(401).json({ message: 'Session invalide.' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: 'Session expirée, reconnectez-vous.' });
  }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'Action non autorisée pour votre profil.' });

const signToken = (user) => jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: '7d' });

/** Gestion d'erreurs async sans try/catch partout. */
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { auth, requireRole, signToken, wrap };
