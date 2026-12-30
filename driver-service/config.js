// Tous les réglages du service, au même endroit
const path = require('path');

// Lit une variable. Sur un serveur (APP_ENV=production), une variable oubliée arrête
// le service tout de suite, au lieu de le laisser tourner avec une valeur fausse
function read(name, localValue) {
  const value = process.env[name];
  if (value) return value;

  if (process.env.APP_ENV === 'production') {
    console.error(`[Config] Variable manquante: ${name}`);
    process.exit(1);
  }
  return localValue;
}

module.exports = {
  PORT:            read('DRIVER_SERVICE_PORT', '50052'),
  MONITORING_PORT: read('MONITORING_PORT', '9102'),
  KAFKA_BROKER:    read('KAFKA_BROKER', 'localhost:9092'),
  MONGO_URI:       read('MONGO_URI', 'mongodb://localhost:27017/drivers'),
  PROTO_DIR:       read('PROTO_DIR', path.join(__dirname, '../proto'))
};
