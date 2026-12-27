const express = require('express');
const { getPublicTaskStatus } = require('../controllers/public.controller');

const router = express.Router();

// Public by design: app.js mounts this router WITHOUT the authentication /
// permission-matrix gate that wraps every other router. Only safe, minimal,
// read-only status data is exposed (see controllers/public.controller.js).
// The route-permission-matrix audit test documents this exemption.
router.get('/tasks/:token', getPublicTaskStatus);

module.exports = { router, basePath: '/public' };
