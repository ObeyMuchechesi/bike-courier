/**
 * Creates or promotes the single allow-listed super administrator.
 * Run `npm run bootstrap:admin -- --email you@example.com` from an interactive terminal.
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

const readHidden = (prompt) =>
  new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
      reject(new Error('Run this command in an interactive terminal or set SUPER_ADMIN_PASSWORD securely.'));
      return;
    }

    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let value = '';
    const finish = (error) => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.removeListener('data', onData);
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\u0003') return finish(new Error('Setup cancelled.'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else value += char;
      }
    };
    process.stdin.on('data', onData);
  });

const run = async () => {
  const allowedEmail = String(process.env.SUPER_ADMIN_EMAIL || '').toLowerCase().trim();
  const email = String(flag('email') || allowedEmail).toLowerCase().trim();
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
  if (!allowedEmail || email !== allowedEmail) {
    throw new Error('The requested email does not match the configured SUPER_ADMIN_EMAIL allowlist.');
  }

  const password = process.env.SUPER_ADMIN_PASSWORD || (await readHidden('New super-admin password (hidden): '));
  if (password.length < 12) throw new Error('Use a password of at least 12 characters.');

  await mongoose.connect(process.env.MONGODB_URI);
  const existingSuperAdmin = await User.findOne({ role: 'superadmin', email: { $ne: email } }).select('_id');
  if (existingSuperAdmin) throw new Error('A different super administrator already exists.');

  const user = await User.findOne({ email }).select('+password');
  const passwordHash = await bcrypt.hash(password, 12);
  if (user) {
    user.role = 'superadmin';
    user.password = passwordHash;
    user.isBlocked = false;
    await user.save();
    console.log(`Super administrator set up for ${email}.`);
  } else {
    await User.create({
      name: process.env.SUPER_ADMIN_NAME || 'Super Administrator',
      email,
      password: passwordHash,
      role: 'superadmin',
      phone: '',
    });
    console.log(`Super administrator created for ${email}.`);
  }
};

run()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
