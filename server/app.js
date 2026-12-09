require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const mongoose = require('mongoose');

const { fees } = require('./config/fees');
const paynow = require('./services/paynow');

const app = express();
if (process.env.VERCEL) app.set('trust proxy', 1);

const allowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || !allowedOrigins.length) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      // Local dev runs the client on whatever port is free.
      if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return callback(null, true);
      if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    },
  })
);

// PayNow posts form-encoded results; the raw body is needed for the hash check.
app.use('/api/paynow', require('./routes/paynow'));

app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    paynow: paynow.isConfigured() ? 'configured' : 'missing',
    time: new Date().toISOString(),
  });
});

app.get('/api/meta', (req, res) => {
  res.json({
    name: 'BikeCourier',
    fees: fees(),
    parcelCategories: require('./services/pricing').CATEGORIES,
    maxWeightKg: require('./models/DeliveryRequest').MAX_WEIGHT_KG,
    payments: { paynow: paynow.isConfigured() },
  });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/rider-verification', require('./routes/riderVerification'));
app.use('/api/fleet', require('./routes/fleet'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/geo', require('./routes/geo'));
app.use('/api/deliveries', require('./routes/deliveries'));
app.use('/api/media', require('./routes/media'));
app.use('/api/wallet', require('./routes/wallet'));
app.use('/api/safety', require('./routes/safety'));
app.use('/api/admin', require('./routes/admin'));

app.use(require('./middleware/error').notFound);
app.use(require('./middleware/error').errorHandler);

module.exports = app;
