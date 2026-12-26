'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { listVillages } = require('../controllers/village.controller');

const router = express.Router();

router.get('/', authenticate, listVillages);

module.exports = { router, basePath: '/villages' };
