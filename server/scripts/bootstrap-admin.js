/**
 * Creates or promotes a super admin.
 *
 *   node scripts/bootstrap-admin.js --email you@example.com --password 'secret' --name "You"
 *   (or set ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME)
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? undefined : args[index + 1];
};

const email = (flag('email') || process.env.ADMIN_EMAIL || '').toLowerCase().trim();
const password = flag('password') || process.env.ADMIN_PASSWORD || '';
const name = flag('name') || process.env.ADMIN_NAME || 'Super Admin';

const run = async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
  if (!email || !password) throw new Error('Pass --email and --password (or ADMIN_EMAIL / ADMIN_PASSWORD).');
  if (password.length < 8) throw new Error('Use a password of at least 8 characters.');

  await mongoose.connect(process.env.MONGODB_URI);

  const hashed = await bcrypt.hash(password, 10);
  const existing = await User.findOne({ email });

  if (existing) {
    existing.role = 'admin';
    existing.password = hashed;
    existing.isBlocked = false;
    await existing.save();
    console.log(`Updated ${email} as admin.`);
  } else {
    await User.create({ name, email, password: hashed, role: 'admin', phone: '' });
    console.log(`Created admin ${email}.`);
  }

  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error(err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
