export function notFound(req, res) {
  res.status(404).json({
    error: 'Route not found.'
  });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error?.name === 'ZodError') {
    return res.status(400).json({
      error: 'Invalid request data.',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });
  }

  const status = Number(error?.status) || 500;

  // Expected client errors (4xx) are not server failures.
  // Log unexpected server errors only.
  if (status >= 500) {
    console.error('TradePilot API error:', error);
  }

  return res.status(status).json({
    error: status < 500
      ? error.message
      : 'An unexpected server error occurred.'
  });
}
