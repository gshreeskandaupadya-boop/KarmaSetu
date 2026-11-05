const express = require('express');
const { authenticate } = require('../middleware/auth');
const { listSchemes } = require('../controllers/scheme.controller');

const router = express.Router();

router.get('/', authenticate, listSchemes);

module.exports = { router, basePath: '/schemes' };
