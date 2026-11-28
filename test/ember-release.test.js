'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const test = require('node:test');
const {createManifest, nextEmberVersion} = require('../chromium/tools/release');
const {DEFAULT_WORK_ROOT, getPortPaths} = require('../chromium/tools/port');

const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
const pin = Buffer.from(publicKey.export({format: 'jwk'}).x, 'base64url').toString('hex');
const hash = crypto.createHash('sha256').update('installer fixture').digest('hex');

test('release feed authenticates both the installer identity and its version', () => {
  const manifest = JSON.parse(createManifest('151.0.7922.174', 17, hash, privateKey, pin));
  const payload = Buffer.from(manifest.payload, 'base64');
  const signature = Buffer.from(manifest.signature, 'base64');
  const identity = JSON.parse(payload);
  assert.equal(identity.version, '151.0.7922.174');
  assert.equal(identity.platform, 'windows-x64');
  assert.equal(identity.sha256, hash);
  assert.equal(identity.bytes, 17);
  assert.ok(crypto.verify(null, payload, publicKey, signature));
  for (const changed of [{version: '151.0.7922.175'}, {sha256: '0'.repeat(64)}, {bytes: 18}]) {
    const tampered = Buffer.from(JSON.stringify({...identity, ...changed}));
    assert.equal(crypto.verify(null, tampered, publicKey, signature), false);
  }
});

test('release publishing refuses mismatched keys and invalid Windows installer identities', () => {
  assert.throws(() => createManifest('151.0.7922.174', 17, hash, privateKey, '0'.repeat(64)),
    /private signing key does not match/);
  for (const [version, bytes, checksum] of [
    ['151.0.7922.65536', 17, hash],
    ['151.0.7922.0174', 17, hash],
    ['151.0.7922.174', 0, hash],
    ['151.0.7922.174', 512 * 1024 * 1024 + 1, hash],
    ['151.0.7922.174', 17, 'bad'],
  ]) {
    assert.throws(() => createManifest(version, bytes, checksum, privateKey, pin),
      /Invalid Ember installer identity/);
  }
});

test('public release number is signed separately from the Windows update version', () => {
  const manifest = JSON.parse(createManifest('151.0.7922.175', 17, hash, privateKey, pin, '1.0.1'));
  const payload = Buffer.from(manifest.payload, 'base64');
  const identity = JSON.parse(payload);
  const signature = Buffer.from(manifest.signature, 'base64');
  assert.equal(identity.version, '151.0.7922.175');
  assert.equal(identity.emberVersion, '1.0.1');
  assert.ok(crypto.verify(null, payload, publicKey, signature));
  const altered = Buffer.from(JSON.stringify({...identity, emberVersion: '2.0.0'}));
  assert.equal(crypto.verify(null, altered, publicKey, signature), false);
  assert.throws(() => createManifest('151.0.7922.175', 17, hash, privateKey, pin, '1.00.1'),
    /Invalid public Ember version/);
});

test('public version bumps allow patch, minor, or major releases and reject reuse and downgrade', () => {
  assert.equal(nextEmberVersion('1.0.9'), '1.0.10');
  assert.equal(nextEmberVersion('1.0.10', '1.1.0'), '1.1.0');
  assert.equal(nextEmberVersion('1.12.0', '2.0.0'), '2.0.0');
  for (const invalid of ['1.0.0', '1.0.10', '1.00.11', '151.0.7922.175']) {
    assert.throws(() => nextEmberVersion('1.0.10', invalid), /higher than 1.0.10/);
  }
});

const timestampWorkRoot = process.env.EMBER_CHROMIUM_ROOT || DEFAULT_WORK_ROOT;
const timestampSource = process.platform === 'win32' ?
  path.join(getPortPaths(timestampWorkRoot).sourceRoot, 'build/compute_build_timestamp.py') : '';

test('Windows release bumps keep the Chromium host tool linker timestamp stable', {
  skip: process.platform !== 'win32' || !fs.existsSync(timestampSource),
}, () => {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-build-timestamp-'));
  const build = path.join(tree, 'build');
  const chrome = path.join(tree, 'chrome');
  const fixture = path.join(build, 'compute_build_timestamp.py');
  fs.mkdirSync(path.join(build, 'util'), {recursive: true});
  fs.mkdirSync(chrome);
  fs.copyFileSync(timestampSource, fixture);
  fs.writeFileSync(path.join(build, 'util/LASTCHANGE.committime'), '1787163547');
  const shim = path.join(timestampWorkRoot, 'tool-shims/python3.exe');
  const python = fs.existsSync(shim) ? shim : 'python';
  for (const release of [175, 176, 177]) {
    fs.writeFileSync(path.join(chrome, 'VERSION'),
      `MAJOR=151\nMINOR=0\nBUILD=7922\nPATCH=${release}\n`);
    const outcome = spawnSync(python, [fixture, 'official'], {
      encoding: 'utf8', timeout: 30000, windowsHide: true,
    });
    assert.equal(outcome.status, 0, outcome.stderr || outcome.error?.message);
    assert.equal(outcome.stdout.trim(), '1787163722');
  }
});
