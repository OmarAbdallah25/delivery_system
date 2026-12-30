const { Kafka } = require('kafkajs');
const config = require('./config');

const kafka = new Kafka({
  clientId: 'notification-service',
  brokers: [config.KAFKA_BROKER],
  retry: { initialRetryTime: 3000, retries: 5 }
});

const consumer = kafka.consumer({ groupId: 'notification-service-group' });

// Le consommateur envoie un "battement" à Kafka toutes les quelques secondes:
// sans battement depuis 30 s, on considère Kafka perdu
let lastHeartbeat = 0;
consumer.on(consumer.events.HEARTBEAT, () => { lastHeartbeat = Date.now(); });

function isKafkaReady() {
  return Date.now() - lastHeartbeat < 30000;
}

const TOPICS = {
  DELIVERY_ASSIGNED:    'delivery.assigned',       // Consommateur
  ORDER_STATUS_UPDATED: 'order.status.updated',    // Consommateur
  LOCATION_UPDATED:     'driver.location.updated'  // Consommateur — AJOUT
};

// Callback injecté depuis index.js
let onEventCallback = null;

// Sans Kafka, le service ne peut pas travailler: il s'arrête et Docker le relance
function stopService(err) {
  console.error('[Notif-Kafka] Kafka injoignable, arrêt du service:', err.message);
  process.exit(1);
}

async function startConsumer(handleEvent) {
  onEventCallback = handleEvent;

  try {
    await consumer.connect();

    // S'abonner aux trois topics
    await consumer.subscribe({
      topics: [
        TOPICS.DELIVERY_ASSIGNED,
        TOPICS.ORDER_STATUS_UPDATED,
        TOPICS.LOCATION_UPDATED    
      ],
      fromBeginning: false
    });

    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        const data = JSON.parse(message.value.toString());
        console.log(`[Notif-Kafka] Message reçu sur "${topic}":`, data);

        if (onEventCallback) {
          await onEventCallback(topic, data);
        }
      }
    });

    console.log('[Notif-Kafka] Consommateur démarré - écoute: delivery.assigned, order.status.updated, driver.location.updated');
  } catch (err) {
    stopService(err);
  }
}

module.exports = { startConsumer, isKafkaReady, TOPICS };