import { createServer } from 'node:http';
import { PayGate } from '@paygate/node';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { OrderStore } from './store.ts';

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const paygate = new PayGate({
  keyId: config.keyId,
  keySecret: config.keySecret,
  baseUrl: config.apiUrl,
});

createServer(createApp(config, paygate, new OrderStore())).listen(config.port, () => {
  console.log(`Demo shop on ${config.shopUrl} (PayGate ${paygate.mode} mode)`);
});
