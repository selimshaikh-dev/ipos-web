
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const backendCertificatePath = path.resolve(
  __dirname,
  '..',
  'certificates',
  'backend-dev.crt'
);

const backendCertificate = fs.readFileSync(
  backendCertificatePath
);

const backendAgent = new https.Agent({
  ca: backendCertificate,
  rejectUnauthorized: true,
  keepAlive: true
});

module.exports = {
  '/api/**': {
    target: 'https://localhost:7192',
    secure: true,
    changeOrigin: true,
    ws: true,
    rewriteWsOrigin: false,
    agent: backendAgent
  }
};
