const { Kafka } = require('kafkajs');
const config = require('./config');

const kafka = new Kafka({
  clientId: 'driver-service',
  brokers: [config.KAFKA_BROKER],
  retry: { initialRetryTime: 3000, retries: 5 }
});

const producer = kafka.producer();
const consumer = kafka.consumer({ groupId: 'driver-service-group' });

// Le consommateur envoie un "battement" à Kafka toutes les quelques secondes:
// sans battement depuis 30 s, on considère Kafka perdu
let lastHeartbeat = 0;
consumer.on(consumer.events.HEARTBEAT, () => { lastHeartbeat = Date.now(); });

function isKafkaReady() {
  return Date.now() - lastHeartbeat < 30000;
}

// Topics utilisés par ce microservice
const TOPICS = {
  ORDER_CREATED:      'order.created',       // Consommateur
  DELIVERY_ASSIGNED:  'delivery.assigned',   // Producteur
  LOCATION_UPDATED:   'driver.location.updated' // Producteur
};

// Callback appelé quand une nouvelle commande est détectée
let onOrderCreatedCallback = null;

// Sans Kafka, le service ne peut pas travailler: il s'arrête et Docker le relance
function stopService(err) {
  console.error('[Driver-Kafka] Kafka injoignable, arrêt du service:', err.message);
  process.exit(1);
}

async function connectProducer() {
  try {
    await producer.connect();
    console.log('[Driver-Kafka] Producteur connecté');
  } catch (err) {
    stopService(err);
  }
}

/**
 * Lance le consommateur Kafka
 * Écoute "order.created" et appelle le callback pour assigner un livreur
 */
async function startConsumer(handleOrderCreated) {
  try {
    onOrderCreatedCallback = handleOrderCreated;
    await consumer.connect();
    await consumer.subscribe({ topic: TOPICS.ORDER_CREATED, fromBeginning: false });

    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        const data = JSON.parse(message.value.toString());
        console.log(`[Driver-Kafka] Message reçu sur "${topic}":`, data);

        if (topic === TOPICS.ORDER_CREATED && onOrderCreatedCallback) {
          await onOrderCreatedCallback(data);
        }
      }
    });

    console.log('[Driver-Kafka] Consommateur démarré - écoute: order.created');
  } catch (err) {
    stopService(err);
  }
}

async function publishEvent(topic, eventData) {
  try {
    await producer.send({
      topic,
      messages: [{ key: eventData.order_id || String(Date.now()), value: JSON.stringify(eventData) }]
    });
    console.log(`[Driver-Kafka] Événement publié sur "${topic}":`, eventData);
  } catch (err) {
    console.error(`[Driver-Kafka] Erreur publication:`, err.message);
  }
}

module.exports = { connectProducer, startConsumer, publishEvent, isKafkaReady, TOPICS };