'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const test = require('node:test');

const patchesRoot = path.join(__dirname, '../chromium/patches');
const nativeHeaderPath = 'chrome/browser/ui/views/ember/ember_page_tint_math.h';
const nativeRoot = process.env.EMBER_CHROMIUM_ROOT || 'C:/src/ember-chromium';
const compiler = path.join(nativeRoot,
  'configuration/build/src/third_party/llvm-build/Release+Asserts/bin/clang-cl.exe');

test('spatial page tint native math keeps neutral fallback, locality and contrast', {
  skip: process.platform !== 'win32' || !fs.existsSync(compiler),
}, () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-page-tint-test-'));
  const patches = fs.readFileSync(path.join(patchesRoot, 'series'), 'utf8')
    .split(/\r?\n/).filter(line => line && !line.startsWith('#'))
    .map(entry => path.join(patchesRoot, entry))
    .filter(patch => fs.readFileSync(patch, 'utf8').includes(
      `diff --git a/${nativeHeaderPath} b/${nativeHeaderPath}\n`));
  assert.ok(patches.length, 'persist the tested native implementation in the patch stack');
  for (const patch of patches) {
    const applied = spawnSync('git', ['apply', '--no-index',
      '--include=' + nativeHeaderPath, patch],
    {cwd: scratch, encoding: 'utf8', windowsHide: true, timeout: 10000});
    assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  }
  const executable = path.join(scratch, 'page-tint-test.exe');
  const result = spawnSync(compiler, ['/std:c++20', '/O2', '/MD',
    '/I' + path.dirname(path.join(scratch, nativeHeaderPath)),
    '/Fo' + path.join(scratch, 'page-tint-test.obj'),
    '/Fe' + executable, path.join(__dirname, 'native/page-tint-math.cc')],
  {encoding: 'utf8', windowsHide: true, timeout: 60000});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const run = spawnSync(executable, [], {windowsHide: true, timeout: 10000});
  assert.equal(run.status, 0, `Native colour-field invariant failed: ${run.status}`);
});
