const http = require('http');
const metrics = require('prom-client');
const config = require('./config');
const db = require('./db');

// ─── Les chiffres (/metrics) ───────────────────────────────────────────────────
metrics.collectDefaultMetrics(); // mémoire, CPU... du processus

const grpcDuration = new metrics.Histogram({
  name: 'grpc_request_duration_seconds',
  help: 'Durée des appels gRPC, par méthode et par code de réponse (0 = OK)',
  labelNames: ['method', 'code']
});

// Combien de commandes attendent un livreur, compté à chaque lecture de /metrics
new metrics.Gauge({
  name: 'waiting_orders',
  help: 'Commandes en attente d\'un livreur',
  async collect() {
    this.set(await db.countWaitingOrders());
  }
});

// Entoure chaque méthode gRPC d'un chronomètre, sans toucher à son code
function measureAll(handlers) {
  const measured = {};
  for (const [method, handler] of Object.entries(handlers)) {
    measured[method] = (call, callback) => {
      const stop = grpcDuration.startTimer({ method });
      return handler(call, (err, response) => {
        stop({ code: err ? (err.code ?? 2) : 0 }); // 2 = erreur inconnue
        callback(err, response);
      });
    };
  }
  return measured;
}

// ─── Petit serveur HTTP, à part du port gRPC ───────────────────────────────────
// /health  : le processus répond          (sinon: le redémarrer)
// /ready   : ses dépendances répondent    (sinon: ne pas lui envoyer de demandes)
// /metrics : les chiffres pour Prometheus
function startMonitoring(getChecks) {
  const server = http.createServer(async (req, res) => {
    const json = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    try {
      if (req.url === '/health') return json(200, { status: 'OK' });

      if (req.url === '/ready') {
        const checks = await getChecks();
        const ready = Object.values(checks).every(Boolean);
        return json(ready ? 200 : 503, { ready, checks });
      }

      if (req.url === '/metrics') {
        const body = await metrics.register.metrics();
        res.writeHead(200, { 'Content-Type': metrics.register.contentType });
        return res.end(body);
      }

      json(404, { error: 'Page inconnue' });
    } catch (err) {
      json(503, { ready: false, error: err.message });
    }
  });

  server.listen(config.MONITORING_PORT, () => {
    console.log(`[Monitoring] /health /ready /metrics sur le port ${config.MONITORING_PORT}`);
  });
}

module.exports = { startMonitoring, measureAll };
