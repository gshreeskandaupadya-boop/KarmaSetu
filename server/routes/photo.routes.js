const express = require('express');
const { authenticate } = require('../middleware/auth');
const { getPhoto } = require('../controllers/photo.controller');

const router = express.Router();
router.use(authenticate);
router.get('/:photoId', getPhoto);

module.exports = { router, basePath: '/photos' };
