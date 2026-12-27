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
  ['role strings in the role constants', 'constants/roles.jsx', "export const HEAD = 'HEAD_ROOMMATE';\n"],
  ['role strings in the demo store', 'demo/foo.js', "export const role = 'HEAD_ROOMMATE';\n"],
];

for (const [name, file, code, rule] of REJECTED) {
  test(`lint rejects ${name}`, async () => assert.deepEqual(await rulesHit(file, code), [rule]));
}

for (const [name, file, code] of ACCEPTED) {
  test(`lint accepts ${name}`, async () => assert.deepEqual(await rulesHit(file, code), []));
}
