import { generateKeyPairSync } from 'node:crypto';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
console.log(privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'));
