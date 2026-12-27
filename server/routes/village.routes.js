'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listVillages, createVillage, updateVillage } = require('../controllers/village.controller');

const router = express.Router();

router.use(authenticate);
router.get('/', listVillages);
router.post('/', requireRole('Admin'), createVillage);
router.patch('/:id', requireRole('Admin'), updateVillage);

module.exports = { router, basePath: '/villages' };
