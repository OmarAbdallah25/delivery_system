const { Kafka } = require('kafkajs');
const config = require('./config');

const kafka = new Kafka({
  clientId: 'order-service',
  brokers: [config.KAFKA_BROKER],
  retry: { initialRetryTime: 3000, retries: 5 }
});

const producer = kafka.producer();
const consumer = kafka.consumer({ groupId: 'order-service-group' });

// Le consommateur envoie un "battement" à Kafka toutes les quelques secondes:
// sans battement depuis 30 s, on considère Kafka perdu
let lastHeartbeat = 0;
consumer.on(consumer.events.HEARTBEAT, () => { lastHeartbeat = Date.now(); });

function isKafkaReady() {
  return Date.now() - lastHeartbeat < 30000;
}

// Sans Kafka, le service ne peut pas travailler: il s'arrête et Docker le relance
function stopService(err) {
  console.error('[Order-Kafka] Kafka injoignable, arrêt du service:', err.message);
  process.exit(1);
}

async function connectProducer() {
  try {
    await producer.connect();
    console.log('[Order-Kafka] Producteur connecté');
  } catch (err) {
    stopService(err);
  }
}

// Publie un événement sur un topic Kafka
async function publishEvent(topic, eventData) {
  try {
    await producer.send({
      topic,
      messages: [
        {
          key: eventData.order_id || String(Date.now()),
          value: JSON.stringify(eventData)
        }
      ]
    });
    console.log(`[Order-Kafka] Événement publié sur "${topic}":`, eventData);
  } catch (err) {
    console.error(`[Order-Kafka] Erreur publication sur "${topic}":`, err.message);
  }
}

// Écoute "delivery.assigned" et passe chaque message à la fonction reçue
async function startConsumer(handleDeliveryAssigned) {
  try {
    await consumer.connect();
    await consumer.subscribe({ topic: TOPICS.DELIVERY_ASSIGNED, fromBeginning: true });

    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        const data = JSON.parse(message.value.toString());
        console.log(`[Order-Kafka] Message reçu sur "${topic}":`, data);
        await handleDeliveryAssigned(data);
      }
    });

    console.log('[Order-Kafka] Consommateur démarré - écoute: delivery.assigned');
  } catch (err) {
    stopService(err);
  }
}

// Topics utilisés par ce microservice
const TOPICS = {
  ORDER_CREATED: 'order.created',         // Producteur
  ORDER_STATUS_UPDATED: 'order.status.updated', // Producteur
  DELIVERY_ASSIGNED: 'delivery.assigned'  // Consommateur
};

module.exports = { connectProducer, startConsumer, publishEvent, isKafkaReady, TOPICS };