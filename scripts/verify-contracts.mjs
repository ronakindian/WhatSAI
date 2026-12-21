import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const serverContractPath = path.join(root, 'server', 'src', 'contracts', 'api.ts');
const appContractPath = path.join(root, 'app', 'src', 'types', 'api.ts');
const appApiServicePath = path.join(root, 'app', 'src', 'services', 'api.ts');
const appSocketServicePath = path.join(root, 'app', 'src', 'services', 'socket.ts');

const serverRoutesDir = path.join(root, 'server', 'src', 'routes');
const serverSocketPath = path.join(root, 'server', 'src', 'realtime', 'socket.ts');

function normalize(content) {
  return content
    .replace(/\r\n/g, '\n')
    .replace(/\/\*\*[\s\S]*?\*\//m, '') // allow header comment difference
    .trim();
}

let failed = false;

// 1. Check contract mirror equality
const serverContract = fs.readFileSync(serverContractPath, 'utf8');
const appContract = fs.readFileSync(appContractPath, 'utf8');

if (normalize(serverContract) !== normalize(appContract)) {
  console.error('FAIL: app/src/types/api.ts has drifted from server/src/contracts/api.ts');
  failed = true;
} else {
  console.log('PASS: Shared TypeScript API contracts match exactly');
}

// 2. Extract server REST endpoints
const serverEndpoints = new Set();
for (const file of fs.readdirSync(serverRoutesDir)) {
  if (!file.endsWith('.ts')) continue;
  const src = fs.readFileSync(path.join(serverRoutesDir, file), 'utf8');
  const routeRegex = /router\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g;
  let match;
  while ((match = routeRegex.exec(src)) !== null) {
    const method = match[1].toUpperCase();
    const normalizedPath = (`/api${match[2]}`).replace(/:[a-zA-Z0-9_]+/g, ':param');
    serverEndpoints.add(`${method} ${normalizedPath}`);
  }
}

// 3. Extract mobile app REST endpoint calls
const appApiSrc = fs.readFileSync(appApiServicePath, 'utf8');
const appEndpoints = new Set();
const callRegex = /request(?:<[^>]+>)?\(\s*['"](GET|POST|PUT|PATCH|DELETE)['"]\s*,\s*([`'"])([^`'"]+)\2/g;
let appMatch;
while ((appMatch = callRegex.exec(appApiSrc)) !== null) {
  const method = appMatch[1];
  const rawPath = appMatch[3]
    .replace(/\$\{suffix\}/g, '')
    .split('?')[0]
    .replace(/\$\{[^}]+\}/g, ':param');
  appEndpoints.add(`${method} ${rawPath}`);
}

for (const endpoint of appEndpoints) {
  if (!serverEndpoints.has(endpoint)) {
    console.error(`FAIL: Mobile app calls unknown server endpoint: ${endpoint}`);
    failed = true;
  }
}

if (!failed) {
  console.log(`PASS: All ${appEndpoints.size} mobile REST calls match server routes`);
  console.log(`INFO: Server exposes ${serverEndpoints.size} REST endpoints:`);
  for (const ep of [...serverEndpoints].sort()) {
    console.log(`  - ${ep}`);
  }
}

// 4. Verify Socket.IO events used by app exist in ServerToClientEvents contract
const contractEvents = new Set();
const ifaceMatch = serverContract.match(/export interface ServerToClientEvents \{([\s\S]*?)\}/);
if (ifaceMatch) {
  const eventRegex = /['"]([a-z]+:[a-z]+)['"]/g;
  let evMatch;
  while ((evMatch = eventRegex.exec(ifaceMatch[1])) !== null) {
    contractEvents.add(evMatch[1]);
  }
}

const appSocketSrc = fs.readFileSync(appSocketServicePath, 'utf8');
const usedEvents = new Set();
const listenRegex = /socket\.on\(\s*['"]([a-z]+:[a-z]+)['"]/g;
let listenMatch;
while ((listenMatch = listenRegex.exec(appSocketSrc)) !== null) {
  usedEvents.add(listenMatch[1]);
}

for (const ev of usedEvents) {
  if (!contractEvents.has(ev)) {
    console.error(`FAIL: App listens for undeclared Socket.IO event: ${ev}`);
    failed = true;
  }
}

const serverIndexSrc = fs.readFileSync(path.join(root, 'server', 'src', 'index.ts'), 'utf8');
for (const ev of contractEvents) {
  if (!serverIndexSrc.includes(`'${ev}'`)) {
    console.error(`FAIL: Server never emits declared Socket.IO event: ${ev}`);
    failed = true;
  }
}

if (!fs.existsSync(serverSocketPath)) {
  console.error('FAIL: Missing server/src/realtime/socket.ts');
  failed = true;
}

if (failed) {
  process.exit(1);
}

console.log(`PASS: All ${contractEvents.size} Socket.IO events match between server and app`);
