// Reuse dist only when both build inputs and emitted files still match.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
const cache = path.join(root, 'node_modules', '.cache', 'ui-build.json');
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

function files(directory, prefix = '') {
  if (!fs.existsSync(directory)) return {};
  return Object.fromEntries(fs.readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const name = prefix + entry.name;
      const location = path.join(directory, entry.name);
      return entry.isDirectory()
        ? Object.entries(files(location, name + '/'))
        : [[name, hash(fs.readFileSync(location))]];
    }));
}

function inputs() {
  const selected = {};
  for (const directory of ['src', 'public', 'scripts']) {
    for (const [name, digest] of Object.entries(files(path.join(root, directory)))) {
      if (!/\.(test|spec)\.[^/]+$/.test(name)) selected[directory + '/' + name] = digest;
    }
  }
  for (const name of fs.readdirSync(root).sort()) {
    if (/^(index\.html|package(-lock)?\.json|vite\.config\..+|\.env.*)$/.test(name)) {
      selected[name] = hash(fs.readFileSync(path.join(root, name)));
    }
  }
  const environment = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => /^(VITE_|NODE_ENV$|API_PROXY_TARGET$)/.test(name))
    .sort(([a], [b]) => a.localeCompare(b)));
  return hash(JSON.stringify({ selected, environment, node: process.version }));
}

function main() {
  let previous;
  try { previous = JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { /* First build or invalid cache. */ }
  const force = process.argv.includes('--force') || process.env.FORCE_BUILD === '1'
    || process.env.CLEAN_INSTALL === '1';
  if (!force && previous?.inputs === inputs()
      && fs.existsSync(path.join(output, 'index.html'))
      && JSON.stringify(previous.output) === JSON.stringify(files(output))) {
    console.log('[SKIP] UI unchanged; reusing ui/dist. Version and files unchanged.');
    return;
  }

  // The CMD wrapper opts into version increments; direct npm builds keep the version.
  if (process.env.NO_INCREMENT === '0') {
    const source = path.join(root, 'src', 'App.jsx');
    const original = fs.readFileSync(source, 'utf8');
    const pattern = /(APP_VERSION = ')((?:\d+\.){0,3}\d+)(')/;
    if (!pattern.test(original)) throw new Error('APP_VERSION must be 1 to 4 numeric parts');
    fs.writeFileSync(source, original.replace(pattern, (_, prefix, version, suffix) => {
      const parts = version.split('.');
      parts[parts.length - 1] = String(BigInt(parts.at(-1)) + 1n);
      console.log('[OK] Version: v' + parts.join('.'));
      return prefix + parts.join('.') + suffix;
    }));
  }
  const beforeBuild = inputs();
  const result = spawnSync(process.execPath,
    [path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js'), 'build'],
    { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
  // Do not mark a build current if an input changed while Vite was working.
  if (inputs() !== beforeBuild) throw new Error('UI inputs changed during build; run again.');
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify({ inputs: beforeBuild, output: files(output) }));
}

try { main(); } catch (error) {
  console.error('ERROR: ' + error.message);
  process.exitCode = 1;
}
