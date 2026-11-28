'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const port = require('./port');

const installerName = 'ember-installer-x64.exe';
const manifestName = 'ember-update.json';
const keyRelativePath = 'v11exe/Ember Release Signing/ed25519.pem';
const installerLimit = 512 * 1024 * 1024;
const releaseVersionPatch = path.join(port.PATCHES_ROOT,
  'ember/0077-ember-windows-release-version.patch');
const productVersionPatch = path.join(port.PATCHES_ROOT,
  'ember/0078-ember-product-version.patch');
const updateConfigPath = 'chrome/browser/upgrade_detector/ember_update_config.h';
// Preserve the already-built and staged bootstrap release byte for byte.
const bootstrapWindowsVersion = '151.0.7922.174';

function isWindowsVersion(version) {
  return /^\d+\.\d+\.\d+\.\d+$/.test(version) &&
    version.split('.').every(part => String(Number(part)) === part && Number(part) <= 65535);
}

function isEmberVersion(version) {
  return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) &&
    isWindowsVersion(`${version}.0`);
}

function createManifest(version, bytes, sha256, privateKey, expectedPublicKey, emberVersion) {
  if (!isWindowsVersion(version) || !Number.isSafeInteger(bytes) ||
      bytes <= 0 || bytes > installerLimit || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('Invalid Ember installer identity.');
  }
  if (emberVersion !== undefined && !isEmberVersion(emberVersion)) {
    throw new Error('Invalid public Ember version. Use a number like 1.0.1.');
  }
  const publicKey = crypto.createPublicKey(privateKey).export({format: 'jwk'});
  if (publicKey.crv !== 'Ed25519' ||
      Buffer.from(publicKey.x, 'base64url').toString('hex') !== expectedPublicKey) {
    throw new Error('The private signing key does not match the public key in Ember.');
  }
  const payload = Buffer.from(JSON.stringify({
    schema: 1, product: 'ember', platform: 'windows-x64', version, bytes, sha256,
    emberVersion,
  }));
  return JSON.stringify({
    payload: payload.toString('base64'),
    signature: crypto.sign(null, payload, privateKey).toString('base64'),
  }, null, 2) + '\n';
}

function fileVersion(file) {
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    "$v = (Get-Item -LiteralPath $env:EMBER_RELEASE_INSTALLER -ErrorAction Stop).VersionInfo; " +
      "@($v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart,$v.FilePrivatePart) -join '.'",
  ], {
    env: {...process.env, EMBER_RELEASE_INSTALLER: file},
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  const version = result.stdout?.trim();
  if (result.status !== 0 || !isWindowsVersion(version || '')) {
    throw new Error('Could not read the installer’s Windows version.');
  }
  return version;
}

function sourceVersion(text) {
  const version = ['MAJOR', 'MINOR', 'BUILD', 'PATCH'].map(component =>
    text.match(new RegExp(`^${component}=(\\d+)$`, 'm'))?.[1]).join('.');
  if (!isWindowsVersion(version)) {
    throw new Error('The Chromium source has an invalid Windows version.');
  }
  return version;
}

function productVersion(config) {
  const version = config.match(/kEmberVersion\[\]\s*=\s*"([^"]+)"/)?.[1];
  if (!isEmberVersion(version)) {
    throw new Error('The source has an invalid public Ember version.');
  }
  return version;
}

function nextEmberVersion(current, requested) {
  if (!isEmberVersion(current)) {
    throw new Error('The current public Ember version is invalid.');
  }
  const parts = current.split('.');
  parts[2] = String(Number(parts[2]) + 1);
  const next = requested ?? parts.join('.');
  if (!isEmberVersion(next) || next === current ||
      !port.versionAtLeast(port.parseVersionTuple(next), port.parseVersionTuple(current))) {
    throw new Error(`Choose a public Ember version higher than ${current}.`);
  }
  return next;
}

function bumpRelease(workRoot, requestedVersion) {
  const paths = port.getPortPaths(workRoot);
  port.assertPrepared(paths);
  port.verifyPreparedBuildState(paths);
  const versionPath = path.join(paths.sourceRoot, 'chrome/VERSION');
  const versionText = fs.readFileSync(versionPath, 'utf8');
  const patchText = fs.readFileSync(releaseVersionPatch, 'utf8');
  const configPath = path.join(paths.sourceRoot, updateConfigPath);
  const config = fs.readFileSync(configPath, 'utf8');
  const productPatchText = fs.readFileSync(productVersionPatch, 'utf8');
  const currentProduct = productVersion(config);
  const nextProduct = nextEmberVersion(currentProduct, requestedVersion);
  const productMarker = `inline constexpr char kEmberVersion[] = "${currentProduct}";`;
  const nextProductMarker = `inline constexpr char kEmberVersion[] = "${nextProduct}";`;
  const parts = sourceVersion(versionText).split('.');
  const current = Number(parts[3]);
  const marker = `+PATCH=${current}\n`;
  if (current === 65535 || patchText.split(marker).length !== 2) {
    throw new Error('The release patch and prepared Windows version must match.');
  }
  if (productPatchText.split(`+${productMarker}\n`).length !== 2 ||
      config.split(productMarker).length !== 2) {
    throw new Error('The public version patch and prepared Ember version must match.');
  }
  parts[3] = String(current + 1);
  const changes = [
    [releaseVersionPatch, patchText, patchText.replace(marker, `+PATCH=${parts[3]}\n`)],
    [versionPath, versionText, versionText.replace(/^PATCH=\d+$/m, `PATCH=${parts[3]}`)],
    [productVersionPatch, productPatchText,
      productPatchText.replace(`+${productMarker}\n`, `+${nextProductMarker}\n`)],
    [configPath, config, config.replace(productMarker, nextProductMarker)],
  ];
  const attempted = [];
  try {
    for (const change of changes) {
      attempted.push(change);
      fs.writeFileSync(change[0], change[2]);
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const [file, before] of attempted.reverse()) {
      try {
        fs.writeFileSync(file, before);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
      }
    }
    if (rollbackErrors.length) {
      throw new Error(`Version bump failed and needs manual recovery. ${rollbackErrors.join(' ')}`,
        {cause: error});
    }
    throw error;
  }
  console.log(`Ember ${nextProduct} (Windows build ${parts.join('.')})\nRun chromium:prepare before the next build.`);
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.alloc(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    for (let count; (count = fs.readSync(fd, buffer, 0, buffer.length, null));) {
      hash.update(buffer.subarray(0, count));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function stageRelease(workRoot) {
  const paths = port.getPortPaths(workRoot);
  port.assertPrepared(paths);
  port.verifyPreparedBuildState(paths);
  const installer = port.packageArtifactPlan(paths).find(item => item.kind === 'installer').destination;
  const keyPath = path.join(process.env.LOCALAPPDATA, keyRelativePath);
  const config = fs.readFileSync(path.join(paths.sourceRoot, updateConfigPath), 'utf8');
  const emberVersion = productVersion(config);
  const expectedPublicKey = config.match(/kUpdatePublicKeyHex\[\]\s*=\s*"([a-f0-9]{64})"/)?.[1];
  if (!expectedPublicKey || !fs.existsSync(keyPath)) {
    throw new Error(`The Ember release signing key is required at ${keyPath}.`);
  }
  const versionText = fs.readFileSync(path.join(paths.sourceRoot, 'chrome/VERSION'), 'utf8');
  const version = sourceVersion(versionText);
  const builtInstaller = path.join(paths.outputRoot, 'mini_installer.exe');
  if (fileVersion(installer) !== version || fileVersion(builtInstaller) !== version) {
    throw new Error('Build and package the current Ember version before preparing a release.');
  }
  const digest = sha256(installer);
  if (digest !== sha256(builtInstaller)) {
    throw new Error('The packaged installer does not match the current build.');
  }

  const bytes = fs.statSync(installer).size;
  const manifest = createManifest(version, bytes, digest,
    crypto.createPrivateKey(fs.readFileSync(keyPath)), expectedPublicKey,
    version === bootstrapWindowsVersion ? undefined : emberVersion);
  const tag = `ember-windows-${version}`;
  const directory = path.join(paths.workRoot, 'releases', tag);
  fs.mkdirSync(directory, {recursive: true});
  const asset = path.join(directory, installerName);
  const manifestPath = path.join(directory, manifestName);
  if (fs.existsSync(asset)) {
    if (sha256(asset) !== digest) {
      throw new Error(`Release ${tag} has different bytes. Increment the Ember version.`);
    }
  } else {
    fs.copyFileSync(installer, asset, fs.constants.COPYFILE_EXCL);
    if (sha256(asset) !== digest) {
      fs.unlinkSync(asset);
      throw new Error('The installer changed during packaging. Try again.');
    }
  }
  if (fs.existsSync(manifestPath)) {
    if (fs.readFileSync(manifestPath, 'utf8') !== manifest) {
      throw new Error(`Existing signed manifest differs for ${tag}.`);
    }
  } else {
    fs.writeFileSync(manifestPath, manifest, {flag: 'wx'});
  }
  console.log(`Release title: Ember ${emberVersion}\nRelease tag: ${tag}\nUpload both files from ${directory} to that GitHub Release.`);
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const bump = args[0] === '--bump';
    if (bump) args.shift();
    const requestedVersion = bump && args[0] && args[0] !== '--work-root' ? args.shift() : undefined;
    if (args.length !== 2 || args[0] !== '--work-root' || process.platform !== 'win32') {
      throw new Error('Usage on Windows: npm run chromium:release -- [--bump [VERSION]] --work-root C:/src/ember-chromium');
    }
    if (bump) bumpRelease(args[1], requestedVersion);
    else stageRelease(args[1]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {createManifest, nextEmberVersion};
