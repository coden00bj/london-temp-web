'use strict';
/*
 * london-temp-web -- serves the multi-page London climate report.
 * No login; rate-limited for basic abuse protection. Sits behind the
 * Cloudflare tunnel (cloudflared -> 127.0.0.1:PORT), so the real client IP
 * arrives in the CF-Connecting-IP header.
 */
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const compression = require('compression');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');

app.disable('x-powered-by');
// cloudflared connects from loopback; trust it so req.ip reflects XFF.
app.set('trust proxy', 'loopback');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"], // pages use inline <style>
      imgSrc: ["'self'", 'data:'],
      scriptSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'self'"],
      upgradeInsecureRequests: [],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());

// Real client IP: Cloudflare sets CF-Connecting-IP; fall back to req.ip.
const clientIp = (req) => req.headers['cf-connecting-ip'] || req.ip;

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 150,                 // generous: a full crawl of the site is ~40 requests
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientIp,
  message: { error: 'Too many requests — please slow down and try again in a minute.' },
});
app.use(limiter);

app.get('/healthz', (_req, res) => res.type('text').send('ok'));

app.use(express.static(PUBLIC, {
  extensions: ['html'],           // /averages -> averages.html
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.png')) res.setHeader('Cache-Control', 'public, max-age=86400');
  },
}));

// Friendly 404
app.use((_req, res) => res.status(404).sendFile(path.join(PUBLIC, '404.html')));

app.listen(PORT, () => console.log(`london-temp-web listening on :${PORT}`));
