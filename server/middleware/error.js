const notFound = (req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: `No route for ${req.method} ${req.originalUrl}.` });
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const status = err.status || (err.name === 'ValidationError' ? 400 : 500);
  if (status >= 500) console.error(err);

  if (err.name === 'ValidationError') {
    return res.status(400).json({
      error: 'VALIDATION',
      message: Object.values(err.errors)[0]?.message || 'Please check the form and try again.',
    });
  }

  if (err.code === 11000) {
    return res.status(409).json({ error: 'DUPLICATE', message: 'That record already exists.' });
  }

  return res.status(status).json({
    error: err.code || 'SERVER_ERROR',
    message: err.message || 'Something went wrong.',
  });
};

module.exports = { notFound, errorHandler };
