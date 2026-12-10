'use strict';

/** Envuelve un handler async para que sus rechazos lleguen al errorHandler. */
function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function parseListQuery(query = {}) {
  return {
    page: query.page,
    limit: query.limit,
    order: query.order,
    direction: query.direction,
    q: query.q,
    includeInactive: query.includeInactive === 'true'
  };
}

module.exports = { asyncHandler, parseListQuery };
