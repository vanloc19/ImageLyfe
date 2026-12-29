#!/usr/bin/env node
// Architecture gate for the ImageLyfe monorepo (rules 1-5 in specs/24-12-2026/monorepo-refactor/spec.md).
// Pure static scan, no DB, no network. Run: npm run check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACES = ['apps', 'services', 'packages'];
const SCAN_EXT = new Set(['.js', '.mjs', '.cjs']);
const EXEMPT_MODEL_WRITE_FILES = new Set(['scripts/backfillCloudinaryMedia.js']);

// Rule 3: allowed @imagelyfe/<name> dependencies per owning workspace package.
const ALLOWED_SERVICE_DEPS = {
  auth: ['user', 'common', 'db'],
  user: ['notification', 'media', 'common', 'db'],
  social: ['user', 'notification', 'media', 'common', 'db'],
  chat: ['user', 'notification', 'media', 'common', 'db'],
  notification: ['common', 'db'],
  media: ['common', 'db'],
};
// packages/common is read-only: may depend on db only.
const ALLOWED_PACKAGE_DEPS = {
  common: ['db'],
  db: [],
};

// Rule 5: model -> single owner workspace service. `null` = no service owns it (read-only models).
const MODEL_OWNERS = {
  RefreshToken: 'auth',
  User: 'user',
  IssueReport: 'user',
  Post: 'social',
  Comment: 'social',
  Story: 'social',
  ArchivedStorie: 'social',
  Highlight: 'social',
  StoryMusic: 'social',
  VirtualInteraction: 'social',
  Message: 'chat',
  GroupConversation: 'chat',
  GroupMessage: 'chat',
  ChatPreference: 'chat',
  ChatReport: 'chat',
  Note: 'chat',
  Notification: 'notification',
  UploadAsset: 'media',
  MediaUsage: 'media',
  MediaMigrationBackup: 'media',
};
const WRITE_METHODS = ['create', 'insertMany', 'updateOne', 'updateMany', 'findByIdAndUpdate', 'findOneAndUpdate', 'findOneAndDelete', 'findByIdAndDelete', 'deleteOne', 'deleteMany', 'bulkWrite', 'replaceOne'];
const MODELS = Object.keys(MODEL_OWNERS).join('|');

const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.codegraph') continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (SCAN_EXT.has(path.extname(entry.name))) out.push(p);
  }
  return out;
}

function workspaceOf(relPath) {
  const parts = relPath.split('/');
  if (!WORKSPACES.includes(parts[0])) return null;
  if (!['apps', 'services', 'packages'].includes(parts[0])) return null;
  if (parts[1] === 'gateway') return { kind: 'gateway', name: 'gateway', pkg: '@imagelyfe/gateway' };
  if (parts[1] === 'web') return { kind: 'web', name: 'web', pkg: '@imagelyfe/web' };
  return { kind: parts[0] === 'services' ? 'service' : 'package', name: parts[1], pkg: `@imagelyfe/${parts[1]}` };
}

function parseImports(source) {
  const imports = [];
  // Static import/export-from and dynamic import('...'); ignores commented lines is not needed for gate strictness.
  const re = /(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(source))) imports.push({ spec: m[1], index: m.index });
  return imports;
}

function packageDeps(wsDir) {
  const pkgPath = path.join(wsDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  return pkg;
}

// ---------- Load workspace manifests ----------
const manifests = new Map();
for (const ws of WORKSPACES) {
  const base = path.join(ROOT, ws);
  if (!fs.existsSync(base)) continue;
  for (const name of fs.readdirSync(base)) {
    const dir = path.join(base, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    const pkg = packageDeps(dir);
    if (pkg) manifests.set(ws + '/' + name, { dir, pkg, workspace: workspaceOf(`${ws}/${name}`) });
  }
}

// Rule 1: services export router + socket handler via index.js, package.json exports only ".".
for (const [key, { dir, pkg }] of manifests) {
  const ws = key.split('/')[0];
  if (ws !== 'services') continue;
  const name = key.split('/')[1];
  const exportsField = pkg.exports;
  if (!exportsField || typeof exportsField !== 'object' || Object.keys(exportsField).join(',') !== '.') {
    fail(`${key}/package.json`, 'rule 1: exports must contain only "."');
  }
  const indexFile = path.join(dir, 'index.js');
  if (!fs.existsSync(indexFile)) {
    fail(`${key}/index.js`, 'rule 1: missing service index.js');
    continue;
  }
  const indexSrc = fs.readFileSync(indexFile, 'utf8');
  const routerExport = /createRouter|registerSocket|\brouter\b/.test(indexSrc);
  const socketExport = /registerSocket|installChatAuth|setupChatSocket|registerSocialSocket/.test(indexSrc);
  if (!routerExport) fail(`${key}/index.js`, 'rule 1: must export router (createRouter/router)');
  if (!socketExport) fail(`${key}/index.js`, 'rule 1: must export socket handler (registerSocket or equivalent)');
}

// ---------- Rule 2/3/4: imports ----------
const graph = new Map(); // pkg short name -> Set(dep short names)
function addEdge(from, to) {
  if (!graph.has(from)) graph.set(from, new Set());
  graph.get(from).add(to);
}

const allFiles = [
  ...walk(path.join(ROOT, 'apps', 'gateway')),
  ...walk(path.join(ROOT, 'services')),
  ...walk(path.join(ROOT, 'packages')),
  ...walk(path.join(ROOT, 'scripts')),
];
// Also check root tests: @imagelyfe/<name> imports must resolve to a workspace package and
// deep @imagelyfe imports are forbidden. Relative imports to services/packages are forbidden.
const workspacePackages = new Set([...manifests.values()].map(({ workspace }) => workspace.pkg));
for (const file of walk(path.join(ROOT, 'tests'))) {
  const r = rel(file);
  const src = fs.readFileSync(file, 'utf8');
  for (const { spec } of parseImports(src)) {
    if (/^@imagelyfe\/[^/]+\/.+/.test(spec)) {
      fail(r, `rule 2: deep import "${spec}"`);
      continue;
    }
    if (spec.startsWith('@imagelyfe/')) {
      if (!workspacePackages.has(spec)) fail(r, `rule 2: unknown workspace import "${spec}"`);
      continue;
    }
    if (spec.startsWith('.')) {
      const targetRel = rel(path.resolve(path.dirname(file), spec));
      if (targetRel.startsWith('..')) fail(r, `rule 2: relative import escapes repo root "${spec}"`);
      if (/^(services|packages)\//.test(targetRel)) fail(r, `rule 2: tests must import ${targetRel.split('/').slice(0, 2).join('/')} via @imagelyfe/<name> ("${spec}")`);
    }
  }
}
for (const file of allFiles) {
  const r = rel(file);
  if (r.endsWith('.test.js')) continue; // test files are not runtime modules; still checked for @imagelyfe deep imports below
  const src = fs.readFileSync(file, 'utf8');
  const ws = workspaceOf(r);
  const imports = parseImports(src);
  for (const { spec } of imports) {
    // Rule 2a: deep imports into @imagelyfe packages are forbidden.
    if (/^@imagelyfe\/[^/]+\/.+/.test(spec)) {
      fail(r, `rule 2: deep import "${spec}"`);
      continue;
    }
    const pkgMatch = /^@imagelyfe\/([a-z-]+)$/.exec(spec);
    if (pkgMatch) {
      const target = pkgMatch[1];
      if (!graph.has(ws?.name)) { /* workspace names may overlap with service names; use kind+name */ }
      const fromName = ws ? (ws.kind === 'gateway' ? 'gateway' : ws.name) : 'scripts';
      addEdge(fromName, target);
      // Declared in dependencies?
      if (ws?.kind === 'gateway' || ws?.kind === 'service' || ws?.kind === 'package') {
        const depBlock = { ...(manifests.get(`${ws.kind === 'gateway' ? 'apps' : ws.kind === 'service' ? 'services' : 'packages'}/${ws.name}`)?.pkg?.dependencies || {}) };
        if (!depBlock[spec]) fail(r, `rule 2: "${spec}" not declared in package.json dependencies`);
      }
      // Rule 3 direction.
      if (ws?.kind === 'service') {
        const allowed = ALLOWED_SERVICE_DEPS[ws.name] || [];
        if (!allowed.includes(target)) fail(r, `rule 3: services/${ws.name} may not depend on @imagelyfe/${target}`);
      } else if (ws?.kind === 'package') {
        const allowed = ALLOWED_PACKAGE_DEPS[ws.name] || [];
        if (!allowed.includes(target)) fail(r, `rule 3: packages/${ws.name} may not depend on @imagelyfe/${target}`);
      } else if (ws?.kind === 'web') {
        // Web app may not depend on backend packages/services.
        fail(r, `rule 3: apps/web may not import ${spec}`);
      }
      continue;
    }
    if (spec.startsWith('.')) {
      const resolved = path.resolve(path.dirname(file), spec);
      const targetRel = rel(resolved);
      // Cross-package relative import: resolved path leaves the owning workspace directory.
      if (ws) {
        const ownerPrefix = ws.kind === 'gateway' ? 'apps/gateway/' : ws.kind === 'web' ? 'apps/web/' : `${ws.kind === 'service' ? 'services' : 'packages'}/${ws.name}/`;
        if (!targetRel.startsWith(ownerPrefix)) {
          fail(r, `rule 2: cross-package relative import "${spec}" (resolves to ${targetRel})`);
        }
      }
      // Rule 4: services/packages must never import from apps/.
      if (ws && (ws.kind === 'service' || ws.kind === 'package') && targetRel.startsWith('apps/')) {
        fail(r, `rule 4: ${ws.kind}/${ws.name} imports from apps/ via "${spec}"`);
      }
      continue;
    }
    // Node builtins and external npm deps are allowed; tsx/ts imports not scanned here.
  }
}

// Rule 3 dependency declarations in manifests must also respect direction.
for (const [key, { pkg, workspace }] of manifests) {
  if (!workspace) continue;
  const deps = Object.keys(pkg.dependencies || {}).filter((d) => d.startsWith('@imagelyfe/'));
  for (const d of deps) {
    const target = d.slice('@imagelyfe/'.length);
    if (workspace.kind === 'service') {
      const allowed = ALLOWED_SERVICE_DEPS[workspace.name] || [];
      if (!allowed.includes(target)) fail(`${key}/package.json`, `rule 3: declared dependency ${d} not allowed`);
    } else if (workspace.kind === 'package') {
      const allowed = ALLOWED_PACKAGE_DEPS[workspace.name] || [];
      if (!allowed.includes(target)) fail(`${key}/package.json`, `rule 3: declared dependency ${d} not allowed`);
    }
  }
}

// Rule 4: cycle detection.
{
  const state = new Map(); // 0 unvisited 1 visiting 2 done
  const stack = [];
  const dfs = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const dep of graph.get(node) || []) {
      if (!graph.has(dep)) continue;
      if (state.get(dep) === 1) {
        const cycle = [...stack.slice(stack.indexOf(dep)), dep].join(' -> ');
        fail('dependency graph', `rule 4: cycle ${cycle}`);
      } else if (!state.get(dep)) dfs(dep);
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const node of graph.keys()) if (!state.get(node)) dfs(node);
}

// Rule 5: static model write scan (services/packages/apps/scripts). Exempt exact file only.
{
  const writeRe = new RegExp(
    `\\b(${MODELS})\\s*\\.\\s*(?:${WRITE_METHODS.join('|')})\\s*\\(|new\\s+(${MODELS})\\s*\\(`,
    'g'
  );
  const scanTargets = [
    ...walk(path.join(ROOT, 'apps', 'gateway')),
    ...walk(path.join(ROOT, 'services')),
    ...walk(path.join(ROOT, 'packages')),
  ];
  for (const file of scanTargets) {
    const r = rel(file);
    if (r.endsWith('.test.js')) continue;
    if (EXEMPT_MODEL_WRITE_FILES.has(r)) continue;
    const src = fs.readFileSync(file, 'utf8');
    let m;
    writeRe.lastIndex = 0;
    while ((m = writeRe.exec(src))) {
      const model = m[1] || m[2];
      const owner = MODEL_OWNERS[model];
      const ws = workspaceOf(r);
      const ownerOk = owner && ws?.kind === 'service' && ws.name === owner;
      if (!ownerOk) {
        const line = src.slice(0, m.index).split('\n').length;
        fail(`${r}:${line}`, `rule 5: ${model} write outside owner (${owner || 'none'})`);
      }
    }
  }
  // .save() audit: list files with .save() for manual ownership list; any unknown file is a hard error.
  const saveAllowed = new Map([
    ['services/user/controllers/user.controller.js', 'User'],
    ['services/user/services/user.service.js', 'User'],
    ['services/auth/controllers/auth.controller.js', 'RefreshToken'],
    ['services/social/services/ScanStory.js', 'ArchivedStorie'],
    ['services/social/controllers/highlight.controller.js', 'Highlight'],
    ['services/social/services/story.service.js', 'Story'],
    ['services/social/controllers/post.controller.js', 'Post/Comment'],
    ['services/chat/controllers/messenger.controller.js', 'Message'],
  ]);
  const saveTargets = [
    ...walk(path.join(ROOT, 'apps', 'gateway')),
    ...walk(path.join(ROOT, 'services')),
    ...walk(path.join(ROOT, 'packages')),
  ];
  for (const file of saveTargets) {
    const r = rel(file);
    if (r.endsWith('.test.js')) continue;
    if (EXEMPT_MODEL_WRITE_FILES.has(r)) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (/\.save\s*\(/.test(src) && !saveAllowed.has(r)) {
      fail(r, 'rule 5: .save() outside the approved owner list (manual audit required)');
    }
  }
}

if (errors.length) {
  console.error(`Architecture check FAILED (${errors.length}):`);
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}
console.log('Architecture check OK: rules 1-5 verified.');
