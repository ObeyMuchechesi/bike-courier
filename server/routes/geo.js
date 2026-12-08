const express = require('express');
const geo = require('../services/geo');
const { auth } = require('../middleware/auth');

const router = express.Router();

router.get('/search', auth('client'), async (req, res, next) => {
  try {
    const results = await geo.search(req.query.q, {
      limit: Math.min(8, Number(req.query.limit) || 5),
      country: String(req.query.country || 'zw').toLowerCase(),
      near:
        Number.isFinite(Number(req.query.lat)) && Number.isFinite(Number(req.query.lng))
          ? { lat: Number(req.query.lat), lng: Number(req.query.lng) }
          : undefined,
    });
    res.json({ results });
  } catch (err) {
    // Address search is a convenience; never block the form on it.
    res.json({ results: [], warning: err.message });
  }
});

router.get('/places', auth('client'), async (req, res, next) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'BAD_COORDINATES', message: 'Choose a location to search nearby outlets.' });
    }

    const results = await geo.nearbyPlaces({
      lat,
      lng,
      query: req.query.q,
      type: String(req.query.type || 'restaurants'),
      limit: Math.min(20, Number(req.query.limit) || 10),
      radiusMeters: Math.min(20000, Number(req.query.radiusMeters) || 12000),
    });
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

router.get('/outlets', auth('client'), async (req, res, next) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'BAD_COORDINATES', message: 'Choose a location to search nearby outlets.' });
    }

    const results = await geo.foodOutlets({
      lat,
      lng,
      query: req.query.q,
      limit: Math.min(20, Number(req.query.limit) || 10),
    });
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

router.get('/reverse', auth('client'), async (req, res, next) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'BAD_REQUEST', message: 'lat and lng must be numbers' });
  }
  try {
    const label = await geo.reverse(lat, lng);
    res.json({ label });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
