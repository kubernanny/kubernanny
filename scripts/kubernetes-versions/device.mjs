// A paired device for run.sh: speaks the end-to-end protocol like the app does, with protocol/dist (npm run build there).
//
//   node device.mjs pair <agent url> <key file>          reads the pairing banner from stdin, writes the key file
//   node device.mjs <GET|POST|DELETE> <path> <key file> [json body]
//
// Prints the answer; exits 1 on any status from 300 on.
import { readFileSync, writeFileSync } from 'node:fs';

import {
  fromBase64Url,
  generateKeyPair,
  keyPairFromSecret,
  parsePublicKey,
  sealRequest,
  toBase64Url,
} from '../../protocol/dist/index.js';

async function call({ url, agentKey, secret }, method, path, body) {
  const device = keyPairFromSecret(fromBase64Url(secret));
  const sealed = sealRequest(device, parsePublicKey(agentKey), {
    method,
    path,
    body,
    time: Date.now(),
    language: 'en',
  });
  const res = await fetch(`${url}/api/e2e`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: sealed.body,
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!res.ok) {
    throw new Error(`refused before the handshake: ${res.status} ${Buffer.from(bytes).toString('utf8').slice(0, 300)}`);
  }
  const answer = sealed.open(bytes);
  process.stdout.write(Buffer.from(answer.body));
  if (answer.status >= 300) {
    throw new Error(`${method} ${path}: ${answer.status}`);
  }
}

const [command, target, file, body] = process.argv.slice(2);
try {
  if (command === 'pair') {
    const link = new URL(/kubernanny:\/\/pair\?\S+/.exec(readFileSync(0, 'utf8'))[0]);
    const device = {
      url: target,
      agentKey: link.searchParams.get('key'),
      secret: toBase64Url(generateKeyPair().secretKey),
    };
    await call(device, 'POST', '/pair', { code: link.searchParams.get('code'), name: 'upgrade-test' });
    writeFileSync(file, JSON.stringify(device), { mode: 0o600 });
  } else {
    await call(JSON.parse(readFileSync(file, 'utf8')), command, target, body && JSON.parse(body));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
