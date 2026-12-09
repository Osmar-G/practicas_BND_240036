'use strict';

const { AsyncLocalStorage } = require('async_hooks');

const storage = new AsyncLocalStorage();

function getContext() {
  return storage.getStore() || null;
}

function runWithContext(context, fn) {
  return storage.run(context, fn);
}

function getRequestId() {
  const ctx = getContext();
  return ctx ? ctx.requestId : null;
}

function getActor() {
  const ctx = getContext();
  return ctx ? ctx.actor : null;
}

function getContextValue(key, fallback = null) {
  const ctx = getContext();
  return ctx && ctx[key] !== undefined ? ctx[key] : fallback;
}

module.exports = { storage, getContext, runWithContext, getRequestId, getActor, getContextValue };
