import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const frontend = fileURLToPath(new URL('../frontend/', import.meta.url));
const { ESLint } = createRequire(path.join(frontend, 'package.json'))('eslint');
const eslint = new ESLint({ cwd: frontend });

async function rulesHit(file, code) {
  const [result] = await eslint.lintText(code, { filePath: path.join('src', file) });
  return result.messages.map((m) => m.ruleId);
}

const REJECTED = [
  ['axios in a page', 'webpages/Foo.jsx', "import axios from 'axios';\nexport default axios;\n", 'no-restricted-imports'],
  ['axios in a test', 'webpages/Foo.test.jsx', "import axios from 'axios';\nexport default axios;\n", 'no-restricted-imports'],
  ['axios in the demo store', 'demo/foo.js', "import axios from 'axios';\nexport default axios;\n", 'no-restricted-imports'],
  ['demo internals in a page', 'webpages/Foo.jsx', "export { loadState } from '../demo/demoStore';\n", 'no-restricted-imports'],
  ['nested demo internals in a page', 'webpages/Foo.jsx', "export { seed } from '../demo/fixtures/rooms';\n", 'no-restricted-imports'],
  ['a page in the demo store', 'demo/foo.js', "export { default } from '../webpages/Rooms';\n", 'no-restricted-imports'],
  ['App in the demo store', 'demo/foo.js', "export { default } from '../App';\n", 'no-restricted-imports'],
  ['App.jsx in the demo store', 'demo/foo.js', "export { default } from '../App.jsx';\n", 'no-restricted-imports'],
  ['App.js in the demo store', 'demo/foo.js', "export { default } from '../App.js';\n", 'no-restricted-imports'],
  ['an axios build file', 'webpages/Foo.jsx', "export { default } from 'axios/dist/axios';\n", 'no-restricted-imports'],
  ['dynamic axios in a page', 'webpages/Foo.jsx', "export const load = () => import('axios');\n", 'no-restricted-syntax'],
  ['dynamic axios in App', 'App.jsx', "export const load = () => import('axios');\n", 'no-restricted-syntax'],
  ['dynamic axios in a test', 'webpages/Foo.test.jsx', "export const axios = require('axios');\n", 'no-restricted-syntax'],
  ['dynamic demo internals in a page', 'webpages/Foo.jsx', "export const load = () => import('../demo/demoStore');\n", 'no-restricted-syntax'],
  ['required demo internals in a page', 'webpages/Foo.jsx', "export const store = require('../demo/demoStore');\n", 'no-restricted-syntax'],
  ['dynamic demo internals in the role constants', 'constants/roles.jsx', "export const load = () => import('../demo/demoStore');\n", 'no-restricted-syntax'],
  ['a dynamic page in the demo store', 'demo/foo.js', "export const load = () => import('../webpages/Rooms');\n", 'no-restricted-syntax'],
  ['dynamic App.jsx in the demo store', 'demo/foo.js', "export const load = () => import('../App.jsx');\n", 'no-restricted-syntax'],
  ['window.fetch', 'webpages/Foo.jsx', "export const load = () => window.fetch('/api/rooms');\n", 'no-restricted-properties'],
  ['global.fetch', 'webpages/Foo.jsx', "export const load = () => global.fetch('/api/rooms');\n", 'no-restricted-properties'],
  ['global.XMLHttpRequest', 'webpages/Foo.jsx', 'export const xhr = () => new global.XMLHttpRequest();\n', 'no-restricted-properties'],
  ['self.fetch', 'webpages/Foo.jsx', "export const load = () => self.fetch('/api/rooms');\n", 'no-restricted-globals'],
  ["CRA's restricted properties", 'webpages/Foo.jsx', "export const load = () => require.ensure([], () => {});\n", 'no-restricted-properties'],
  ['a role string in a template literal', 'webpages/Foo.jsx', 'export const isGuest = (m) => m.role === `GUEST`;\n', 'no-restricted-syntax'],
  ['fetch', 'webpages/Foo.jsx', "export const load = () => fetch('/api/rooms');\n", 'no-restricted-globals'],
  ['XMLHttpRequest', 'webpages/Foo.jsx', 'export const xhr = () => new XMLHttpRequest();\n', 'no-restricted-globals'],
  ["CRA's confusing globals", 'webpages/Foo.jsx', 'export const target = () => event.target;\n', 'no-restricted-globals'],
  ['a raw role string', 'webpages/Foo.jsx', "export const isHead = (m) => m.role === 'HEAD_ROOMMATE';\n", 'no-restricted-syntax'],
  ['debugger', 'webpages/Foo.jsx', 'export function f() {\n  debugger;\n}\n', 'no-debugger'],
];

const ACCEPTED = [
  ['apiClient in a page', 'webpages/Foo.jsx', "export { default } from '../apiClient';\n"],
  ['axios in apiClient', 'apiClient.js', "import axios from 'axios';\nexport default axios;\n"],
  ['the demo store in App', 'App.jsx', "export { resetDemoData } from './demo/demoStore';\n"],
  ['a lazy page', 'App.jsx', "export const load = () => import('./webpages/Rooms');\n"],
  ['the demo store required in a test', 'webpages/Foo.test.jsx', "export const { loadState } = require('../demo/demoStore');\n"],
  ['a window.fetch stub in a test', 'webpages/Foo.test.jsx', "window.fetch = () => {};\n"],
  ['role strings in the role constants', 'constants/roles.jsx', "export const HEAD = 'HEAD_ROOMMATE';\n"],
  ['role strings in the demo store', 'demo/foo.js', "export const role = 'HEAD_ROOMMATE';\n"],
];

for (const [name, file, code, rule] of REJECTED) {
  test(`lint rejects ${name}`, async () => assert.deepEqual(await rulesHit(file, code), [rule]));
}

for (const [name, file, code] of ACCEPTED) {
  test(`lint accepts ${name}`, async () => assert.deepEqual(await rulesHit(file, code), []));
}
