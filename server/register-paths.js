/*
 * Makes server/node_modules available to the server code that now lives in
 * the member folders (A/server, B/server, C/server, D/server).
 *
 * Those folders sit outside server/, so Node would not find express, mongoose
 * and the other dependencies by itself. This file adds server/node_modules to
 * Node's module search path. Every entry point (server.js, app.js, seed,
 * scripts, test runner) loads it first.
 */
const path = require('node:path');
const Module = require('node:module');

const serverModules = path.join(__dirname, 'node_modules');
const current = process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter) : [];
if (!current.includes(serverModules)) {
  process.env.NODE_PATH = [serverModules, ...current].filter(Boolean).join(path.delimiter);
  Module._initPaths();
}
