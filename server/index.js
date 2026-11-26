const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const app = require('./app');

const PORT = process.env.PORT || 5000;

const start = async () => {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is missing. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI, { maxPoolSize: 10 });
  console.log('MongoDB connected');

  app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`));
};

start().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
