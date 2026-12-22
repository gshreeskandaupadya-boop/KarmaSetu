const mongoose = require('mongoose');

/**
 * Connect to MongoDB. The URI always comes from the environment so no
 * credential is ever hard-coded in the repository.
 */
async function connectDB(uri = process.env.MONGO_URI) {
  if (!uri) {
    throw new Error('MONGO_URI is not set. Copy .env.example to .env first.');
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });

  // eslint-disable-next-line no-console
  console.log(`[karmasetu] MongoDB connected (${mongoose.connection.name})`);
  return mongoose.connection;
}

module.exports = connectDB;
