const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const config = require('./config');
const { startMonitoring, measureAll } = require('./monitoring');
const db = require('./db');
const { connectProducer, startConsumer, publishEvent, isKafkaReady, TOPICS } = require('./kafka');

// ─── Chargement du fichier .proto ──────────────────────────────────────────────
const PROTO_PATH = path.join(config.PROTO_DIR, 'driver.proto');

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true
});

const driverProto = grpc.loadPackageDefinition(packageDefinition).driver;

// ─── Implémentation des méthodes gRPC ─────────────────────────────────────────

async function registerDriver(call, callback) {
  try {
    const { name, phone, vehicle } = call.request;

    if (!name || !phone || !vehicle) {
      return callback({
        code: grpc.status.INVALID_ARGUMENT,
        message: 'Champs obligatoires: name, phone, vehicle'
      });
    }

    const driver = await db.createDriver({ driver_id: uuidv4(), name, phone, vehicle });
    console.log(`[Driver-gRPC] Livreur enregistré: ${driver.driver_id}`);
    callback(null, driver);
    onDriverFree();
  } catch (err) {
    callback({ code: grpc.status.INTERNAL, message: err.message });
  }
}

async function getDriver(call, callback) {
  try {
    const { driver_id } = call.request;
    const driver = await db.getDriverById(driver_id);

    if (!driver) {
      return callback({
        code: grpc.status.NOT_FOUND,
        message: `Livreur ${driver_id} introuvable`
      });
    }
    callback(null, driver);
  } catch (err) {
    callback({ code: grpc.status.INTERNAL, message: err.message });
  }
}

/**
 * Met à jour la position GPS du livreur
 * Publié sur Kafka: driver.location.updated
 */
async function updateLocation(call, callback) {
  try {
    const { driver_id, latitude, longitude } = call.request;
    const driver = await db.updateDriverLocation(driver_id, latitude, longitude);

    if (!driver) {
      return callback({
        code: grpc.status.NOT_FOUND,
        message: `Livreur ${driver_id} introuvable`
      });
    }

    // Publier la mise à jour de position
    publishEvent(TOPICS.LOCATION_UPDATED, {
      driver_id,
      latitude,
      longitude,
      timestamp: new Date().toISOString()
    });

    callback(null, driver);
  } catch (err) {
    callback({ code: grpc.status.INTERNAL, message: err.message });
  }
}

async function updateAvailability(call, callback) {
  try {
    const { driver_id, available } = call.request;
    const driver = await db.updateDriverAvailability(driver_id, available);

    if (!driver) {
      return callback({
        code: grpc.status.NOT_FOUND,
        message: `Livreur ${driver_id} introuvable`
      });
    }
    callback(null, driver);
    if (available) onDriverFree();
  } catch (err) {
    callback({ code: grpc.status.INTERNAL, message: err.message });
  }
}

async function getAvailableDrivers(call, callback) {
  try {
    const drivers = await db.getAvailableDrivers();
    callback(null, { drivers });
  } catch (err) {
    callback({ code: grpc.status.INTERNAL, message: err.message });
  }
}

/**
 * Assigne un livreur à une commande
 * Publié sur Kafka: delivery.assigned
 */
async function assignDriver(call, callback) {
  try {
    const { driver_id, order_id } = call.request;
    const driver = await db.assignDriverToOrder(driver_id, order_id);

    if (!driver) {
      return callback({
        code: grpc.status.NOT_FOUND,
        message: `Livreur ${driver_id} introuvable`
      });
    }

    // Publication de l'événement d'assignation
    publishEvent(TOPICS.DELIVERY_ASSIGNED, {
      order_id,
      driver_id,
      driver_name: driver.name,
      driver_phone: driver.phone,
      timestamp: new Date().toISOString()
    });

    console.log(`[Driver-gRPC] Livreur ${driver_id} assigné à la commande ${order_id}`);
    callback(null, driver);
  } catch (err) {
    callback({ code: grpc.status.INTERNAL, message: err.message });
  }
}

// ─── Auto-assignation: la file d'attente ───────────────────────────────────────

// Donne les commandes en attente aux livreurs libres, la plus ancienne d'abord
async function serveWaitingOrders() {
  while (true) {
    const [driver] = await db.getAvailableDrivers();
    if (!driver) {
      console.log('[Driver-File] Aucun livreur libre, les commandes restent en attente');
      return;
    }

    const order = await db.takeOldestWaitingOrder();
    if (!order) return; // file vide

    try {
      await db.assignDriverToOrder(driver.driver_id, order.order_id);
    } catch (err) {
      await db.addWaitingOrder(order); // échec: la commande reprend sa place
      throw err;
    }

    await publishEvent(TOPICS.DELIVERY_ASSIGNED, {
      order_id: order.order_id,
      client_id: order.client_id,
      driver_id: driver.driver_id,
      driver_name: driver.name,
      driver_phone: driver.phone,
      timestamp: new Date().toISOString()
    });

    console.log(`[Driver-File] Livreur ${driver.name} assigné à la commande ${order.order_id}`);
  }
}

// Un seul passage à la fois: sinon deux commandes pourraient prendre le même livreur
let lastRun = Promise.resolve();
function runQueue() {
  lastRun = lastRun.catch(() => {}).then(serveWaitingOrders);
  return lastRun;
}

// Une commande arrive: elle entre dans la file, puis on sert la file
async function handleOrderCreated(orderData) {
  await db.addWaitingOrder({
    order_id: orderData.order_id,
    client_id: orderData.client_id,
    waiting_since: new Date(orderData.timestamp) // l'heure de la commande, pas celle du message
  });
  await runQueue();
}

// Un livreur se libère: on sert la file, sans faire attendre celui qui a appelé
function onDriverFree() {
  runQueue().catch((err) => console.error('[Driver-File] Erreur:', err.message));
}

// ─── Démarrage du serveur gRPC ─────────────────────────────────────────────────
let grpcStarted = false;

async function main() {
  // En premier: /health répond déjà pendant que Kafka se connecte
  startMonitoring(async () => ({
    grpc:     grpcStarted,
    kafka:    isKafkaReady(),
    database: await db.isDbReady()
  }));

  // Connecter Kafka
  await connectProducer();
  await startConsumer(handleOrderCreated);
  onDriverFree(); // au démarrage: servir les commandes restées en attente

  const server = new grpc.Server();

  server.addService(driverProto.DriverService.service, measureAll({
    registerDriver,
    getDriver,
    updateLocation,
    updateAvailability,
    getAvailableDrivers,
    assignDriver
  }));

  server.bindAsync(
    `0.0.0.0:${config.PORT}`,
    grpc.ServerCredentials.createInsecure(),
    (err, port) => {
      if (err) {
        console.error('[Driver-gRPC] Erreur démarrage:', err);
        process.exit(1);
      }
      server.start();
      grpcStarted = true;
      console.log(`\n✅ Driver Service (gRPC) démarré sur le port ${port}`);
      console.log(`   DB: MongoDB`);
      console.log(`   Kafka Topics consommés: order.created`);
      console.log(`   Kafka Topics produits: delivery.assigned, driver.location.updated\n`);
    }
  );
}

main();