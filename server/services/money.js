const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const toAmount = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return round2(parsed);
};

const normalizePhone = (value) => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('263')) digits = `0${digits.slice(3)}`;
  return digits;
};

const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));

module.exports = { round2, toAmount, normalizePhone, validEmail };
