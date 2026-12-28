const { MongoClient } = require('mongodb');

// L'adresse vient de l'environnement : la même image marche en local et sur AWS
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/drivers';
const client = new MongoClient(MONGO_URI);

// ─── Connexion (une seule fois, réutilisée ensuite) ────────────────────────────
let driversCollection = null;

async function getCollection() {
  if (driversCollection) return driversCollection;

  await client.connect();
  const col = client.db().collection('drivers');
  await col.createIndex({ driver_id: 1 }, { unique: true }); // pas deux livreurs avec le même id

  driversCollection = col;
  console.log('[Driver-DB] Connecté à MongoDB');
  return driversCollection;
}

// _id est l'identifiant interne de MongoDB : on ne le renvoie pas
const SANS_ID = { _id: 0 };

// Modifie un livreur et renvoie sa nouvelle version (null s'il n'existe pas)
async function updateDriver(driver_id, changes) {
  const col = await getCollection();
  return col.findOneAndUpdate(
    { driver_id },
    { $set: changes },
    { returnDocument: 'after', projection: SANS_ID }
  );
}

// ─── CRUD ──────────────────────────────────────────────────────────────────────

async function createDriver({ driver_id, name, phone, vehicle }) {
  const col = await getCollection();
  await col.insertOne({
    driver_id,
    name,
    phone,
    vehicle,
    available:        true,
    latitude:         0,
    longitude:        0,
    current_order_id: '',
    created_at:       new Date().toISOString()
  });
  return getDriverById(driver_id);
}

async function getDriverById(driver_id) {
  const col = await getCollection();
  return col.findOne({ driver_id }, { projection: SANS_ID });
}

async function updateDriverLocation(driver_id, latitude, longitude) {
  return updateDriver(driver_id, { latitude, longitude });
}

async function updateDriverAvailability(driver_id, available) {
  return updateDriver(driver_id, { available });
}

async function assignDriverToOrder(driver_id, order_id) {
  return updateDriver(driver_id, { current_order_id: order_id, available: false });
}

async function getAvailableDrivers() {
  const col = await getCollection();
  return col.find({ available: true }, { projection: SANS_ID }).toArray();
}

module.exports = {
  createDriver,
  getDriverById,
  updateDriverLocation,
  updateDriverAvailability,
  assignDriverToOrder,
  getAvailableDrivers
};
