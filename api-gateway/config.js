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
  PORT:                read('PORT', '3000'),
  MONITORING_PORT:     read('MONITORING_PORT', '9100'),
  ORDER_SERVICE_ADDR:  read('ORDER_SERVICE_ADDR', 'localhost:50051'),
  DRIVER_SERVICE_ADDR: read('DRIVER_SERVICE_ADDR', 'localhost:50052'),
  NOTIF_SERVICE_ADDR:  read('NOTIF_SERVICE_ADDR', 'localhost:50053'),
  PROTO_DIR:           read('PROTO_DIR', path.join(__dirname, '../proto'))
};
