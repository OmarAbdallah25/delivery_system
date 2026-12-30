const { MongoClient } = require('mongodb');
const { MONGO_URI } = require('./config');

// L'adresse vient de l'environnement : la même image marche en local et sur AWS
const client = new MongoClient(MONGO_URI);

// ─── Connexion (une seule fois, réutilisée ensuite) ────────────────────────────
let driversCollection = null;
let waitingCollection = null;

async function getCollection() {
  if (driversCollection) return driversCollection;

  await client.connect();
  const col = client.db().collection('drivers');
  await col.createIndex({ driver_id: 1 }, { unique: true }); // pas deux livreurs avec le même id

  driversCollection = col;
  console.log('[Driver-DB] Connecté à MongoDB');
  return driversCollection;
}

// Les commandes qui attendent un livreur, dans la même base
async function getWaitingCollection() {
  if (waitingCollection) return waitingCollection;

  await client.connect();
  const col = client.db().collection('waiting_orders');
  await col.createIndex({ order_id: 1 }, { unique: true }); // pas deux fois la même commande

  waitingCollection = col;
  return waitingCollection;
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

// ─── File d'attente des commandes sans livreur ─────────────────────────────────

// Ajoute une commande à la file (sans effet si elle y est déjà)
async function addWaitingOrder({ order_id, client_id, waiting_since }) {
  const col = await getWaitingCollection();
  await col.updateOne(
    { order_id },
    { $setOnInsert: { client_id, waiting_since } },
    { upsert: true }
  );
}

// Sort la plus ancienne commande de la file (null si la file est vide)
async function takeOldestWaitingOrder() {
  const col = await getWaitingCollection();
  return col.findOneAndDelete({}, { sort: { waiting_since: 1 }, projection: SANS_ID });
}

async function countWaitingOrders() {
  const col = await getWaitingCollection();
  return col.countDocuments();
}

// La base répond-elle ? (pour /ready)
async function isDbReady() {
  await client.db().command({ ping: 1 });
  return true;
}

module.exports = {
  isDbReady,
  countWaitingOrders,
  createDriver,
  getDriverById,
  updateDriverLocation,
  updateDriverAvailability,
  assignDriverToOrder,
  getAvailableDrivers,
  addWaitingOrder,
  takeOldestWaitingOrder
};
