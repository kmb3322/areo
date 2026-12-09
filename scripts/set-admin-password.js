#!/usr/bin/env node
// Sets the admin bootstrap password: any profile that logs in with, registers with,
// or changes its password to this value becomes an admin. Only a scrypt hash is stored.
//   node scripts/set-admin-password.js <password>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const password = process.argv[2];
if (!password) {
  console.error('사용법: node scripts/set-admin-password.js <password>');
  process.exit(1);
}
const file = path.join(__dirname, '..', 'data', 'admin-bootstrap.json');
const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(password, salt, 32).toString('hex');
fs.writeFileSync(file, JSON.stringify({ salt, hash }, null, 2), { mode: 0o600 });
console.log('관리자 비밀번호 저장됨:', file);
