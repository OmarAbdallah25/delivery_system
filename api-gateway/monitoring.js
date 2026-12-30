const http = require('http');
const metrics = require('prom-client');
const config = require('./config');

metrics.collectDefaultMetrics(); // mémoire, CPU... du processus

const httpDuration = new metrics.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Durée des requêtes HTTP, par méthode, route et statut',
  labelNames: ['method', 'route', 'status']
});

// Chronomètre chaque requête, du début jusqu'à l'envoi de la réponse
function measureHttp(req, res, next) {
  const stop = httpDuration.startTimer({ method: req.method });
  res.on('finish', () => {
    // La route ("/api/orders/:id") et pas l'adresse réelle: sinon une série par commande
    const route = req.route ? req.baseUrl + req.route.path : (req.baseUrl || 'autre');
    stop({ route, status: res.statusCode });
  });
  next();
}

// Port à part: /metrics ne doit pas être visible depuis Internet
function startMonitoring() {
  const server = http.createServer(async (req, res) => {
    if (req.url !== '/metrics') {
      res.writeHead(404);
      return res.end();
    }
    try {
      const body = await metrics.register.metrics();
      res.writeHead(200, { 'Content-Type': metrics.register.contentType });
      res.end(body);
    } catch (err) {
      res.writeHead(500);
      res.end(err.message);
    }
  });

  server.listen(config.MONITORING_PORT, () => {
    console.log(`[Monitoring] /metrics sur le port ${config.MONITORING_PORT}`);
  });
}

module.exports = { measureHttp, startMonitoring };
