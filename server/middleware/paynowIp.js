const DEFAULT_PAYNOW_IPS = ['196.44.182.165', '196.43.102.11'];

const normalizeIp = (ip) => String(ip || '').trim().replace(/^::ffff:/i, '');

const allowedIps = () =>
  new Set(
    (process.env.PAYNOW_ALLOWED_IPS || DEFAULT_PAYNOW_IPS.join(','))
      .split(',')
      .map(normalizeIp)
      .filter(Boolean)
  );

module.exports = (req, res, next) => {
  const ip = normalizeIp(req.ip);
  if (!allowedIps().has(ip)) {
    console.warn(`PayNow result rejected from unallowed IP: ${ip || 'unknown'}`);
    return res.status(403).type('text/plain').send('IP_NOT_ALLOWED');
  }
  return next();
};
