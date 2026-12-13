const router = require('express').Router();
const db = require('../db');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { localNow, fmtDate } = require('../services/slots');

router.get('/stats', auth, requireRole('admin'), wrap(async (_req, res) => {
  const today = fmtDate(localNow());
  const n = async (sql, p) => (await db.one(sql, p)).n;
  res.json({
    totalPatients: await n('SELECT COUNT(*)::int AS n FROM patients'),
    totalDoctors: await n('SELECT COUNT(*)::int AS n FROM doctors'),
    pendingDoctors: await n("SELECT COUNT(*)::int AS n FROM doctors WHERE verification_status = 'pending'"),
    totalAppointments: await n('SELECT COUNT(*)::int AS n FROM appointments'),
    todayAppointments: await n("SELECT COUNT(*)::int AS n FROM appointments WHERE appointment_date = $1 AND status <> 'annule'", [today]),
    totalRevenue: await n("SELECT COALESCE(SUM(total_amount),0)::int AS n FROM invoices WHERE status = 'payee'"),
    pendingInvoices: await n("SELECT COUNT(*)::int AS n FROM invoices WHERE status = 'impayee'"),
    appointmentsByStatus: await db.many('SELECT status, COUNT(*)::int AS count FROM appointments GROUP BY status ORDER BY status'),
  });
}));

module.exports = router;
