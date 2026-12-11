class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const badRequest = (msg, details) => new HttpError(400, msg, details);
const notFound = (msg = 'Registro não encontrado') => new HttpError(404, msg);
const conflict = (msg) => new HttpError(409, msg);

// Middleware final do Express
function errorHandler(err, req, res, _next) {
  const status = err.status || 500;
  if (status >= 500) console.error('[erro]', err);
  res.status(status).json({
    error: status >= 500 ? 'Erro interno no servidor' : err.message,
    details: err.details,
  });
}

module.exports = { HttpError, badRequest, notFound, conflict, errorHandler };
