// Verify an off-site backup before restoring it.
//   npx tsx scripts/verify-backup.ts <downloaded-file.db.gz> <kv-key-name> <signature-base64>
// The KV key is "<name>@<sha256>"; the signature is in the key's metadata
// (npx wrangler kv key list --binding BACKUPS --remote, run in workers/mailer).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [file, key, signature] = process.argv.slice(2);
if (!file || !key || !signature) {
  console.error('usage: verify-backup <file.db.gz> <kv-key "name@sha256"> <signature-base64>');
  process.exit(2);
}
const at = key.lastIndexOf('@');
const name = key.slice(0, at);
const keySha = key.slice(at + 1);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const pubPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backup-signing.pub');
const publicKey = crypto.createPublicKey({ key: Buffer.from(fs.readFileSync(pubPath, 'utf8').trim(), 'base64'), format: 'der', type: 'spki' });
const signed = crypto.verify(null, Buffer.from(`${name}\n${sha256}`, 'utf8'), publicKey, Buffer.from(signature, 'base64'));

console.log(`file sha256 matches key:  ${sha256 === keySha ? 'yes' : 'NO'}`);
console.log(`signature valid (Tempo):  ${signed ? 'yes' : 'NO'}`);
if (sha256 !== keySha || !signed) {
  console.error('DO NOT RESTORE this file: it was not produced by the Tempo server or was altered.');
  process.exit(1);
}
console.log('OK to restore.');
