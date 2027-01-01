import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CHECKER = path.join(ROOT, 'scripts/harness-check.mjs');
const { rules } = JSON.parse(readFileSync(path.join(ROOT, 'harness.json'), 'utf8'));
const JAVA = 'backend/src/main/java/com/roomate/app';

/** Rule id -> [file, ...lines]; every line must be caught. */
const VIOLATIONS = {
  'backend-entities-standalone': [`${JAVA}/entities/Foo.java`, 'import com.roomate.app.dto.RoomDto;'],
  'backend-repository-no-upper-layers': [
    `${JAVA}/repository/Foo.java`,
    'import com.roomate.app.service.RoomService;',
    'import static com.roomate.app.service.RoomService.LIMIT;',
  ],
  'backend-dto-no-layers': [`${JAVA}/dto/Foo.java`, 'import com.roomate.app.repository.RoomRepository;'],
  'backend-service-no-controller': [`${JAVA}/service/Foo.java`, 'import com.roomate.app.controller.RoomController;'],
  'backend-controller-via-service': [`${JAVA}/controller/Foo.java`, 'import com.roomate.app.service.implementation.RoomServiceImplt;'],
  'frontend-no-axios': ['frontend/src/webpages/Axios.jsx', "import axios from 'axios';", "import axios from 'axios/dist/axios';"],
  'frontend-pages-no-demo-internals': [
    'frontend/src/webpages/Demo.jsx',
    "import { loadState } from '../demo/demoStore';",
    "import { seed } from '../demo/fixtures/rooms';",
    "} from '../demo/demoStore';",
    "const load = () => import('../demo/demoStore');",
  ],
  'frontend-demo-no-ui': [
    'frontend/src/demo/foo.js',
    "import { useAppData } from '../App';",
    "import { useAppData } from '../App.jsx';",
    "import { useAppData } from '../App.js';",
    "import Rooms from '../webpages/Rooms';",
  ],
  'backend-no-qualified-app-names': [
    `${JAVA}/controller/Qualified.java`,
    'private com.roomate.app.repository.RoomRepository rooms;',
    '@Qualifier("rooms") private com.roomate.app.repository.RoomRepository rooms;',
    '@GetMapping("/rooms") public com.roomate.app.repository.RoomRepository get() {',
  ],
  'backend-no-system-out': [`${JAVA}/config/Out.java`, 'System.out.println("x");'],
  'backend-no-print-stack-trace': [`${JAVA}/config/Trace.java`, 'e.printStackTrace();'],
  'backend-no-ddl-create': ['backend/src/main/resources/application-dev.yml', 'ddl-auto: create-drop'],
  'backend-no-wildcard-cors': [`${JAVA}/config/Cors.java`, 'registry.addMapping("/**").allowedOrigins("*");'],
  'backend-no-disabled-tests': ['backend/src/test/java/com/roomate/app/FooTest.java', '@Disabled("flaky")'],
  'frontend-no-focused-tests': ['frontend/src/Foo.test.jsx', "it.only('works', () => {});", "it.skip.each([1])('works', () => {});", "fit('works', () => {});", "xdescribe('works', () => {});"],
  'frontend-no-raw-role-strings': ['frontend/src/component/Role.jsx', "const isHead = role === 'HEAD_ROOMMATE';", 'const isGuest = role === `GUEST`;'],
  'no-debug-leftover': ['frontend/src/component/Debug.jsx', 'debugger;'],
};

const ALLOWED = [
  [`${JAVA}/entities/Foo.java`, 'package com.roomate.app.entities;'],
  [`${JAVA}/config/Scan.java`, ' * See {@link com.roomate.app.service.RoomService}.', '@ComponentScan("com.roomate.app.config")'],
  ['frontend/src/webpages/Bar.test.jsx', "it('works', () => { profit(1); });"],
  [`${JAVA}/controller/Foo.java`, 'import com.roomate.app.service.RoomService;'],
  [`${JAVA}/service/implementation/Foo.java`, 'import com.roomate.app.repository.RoomRepository;'],
  [`${JAVA}/repository/Foo.java`, 'import static com.roomate.app.entities.room.RoomMemberEnum.GUEST;'],
  [`${JAVA}/config/Cors.java`, 'registry.addMapping("/**").allowedOrigins(origins);'],
  ['backend/src/main/resources/application-dev.yml', 'ddl-auto: validate'],
  ['backend/src/test/resources/application-test.yml', 'ddl-auto: create-drop'],
  ['frontend/src/apiClient.js', "import axios from 'axios';"],
  ['frontend/src/App.jsx', "import { resetDemoData } from './demo/demoStore';"],
  ['frontend/src/webpages/Foo.test.jsx', "const { loadState } = require('../demo/demoStore');"],
  ['frontend/src/constants/roles.jsx', "export const ROLES = { HEAD_ROOMMATE: 'HEAD_ROOMMATE' };"],
];

/** Violations that predate the harness. Remove an entry once its file no longer breaks that rule. */
const KNOWN_VIOLATIONS = [
  `${JAVA}/config/security/JwtAuthenticationFilter.java [backend-no-system-out]`,
  `${JAVA}/config/security/RestAuthenticationEntryPoint.java [backend-no-system-out]`,
  `${JAVA}/controller/AuthController.java [backend-controller-via-service]`,
  `${JAVA}/controller/AuthController.java [backend-no-print-stack-trace]`,
  `${JAVA}/controller/AuthController.java [backend-no-system-out]`,
  `${JAVA}/controller/GroceryController.java [backend-no-print-stack-trace]`,
  `${JAVA}/controller/LedgerController.java [backend-no-print-stack-trace]`,
  `${JAVA}/controller/RoomController.java [backend-no-print-stack-trace]`,
  `${JAVA}/controller/UserController.java [backend-controller-via-service]`,
  `${JAVA}/service/implementation/RoomServiceImplt.java [backend-no-system-out]`,
];

const tempDirs = [];
after(() => tempDirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function check(addFiles) {
  const dir = mkdtempSync(path.join(tmpdir(), 'harness-check-'));
  tempDirs.push(dir);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir });
  const commit = () => {
    git('add', '-A', '-f');
    git('commit', '-q', '--no-verify', '-m', 'x');
  };
  git('init', '-q');
  cpSync(path.join(ROOT, 'harness.json'), path.join(dir, 'harness.json'));
  commit();
  addFiles(dir);
  commit();
  const run = spawnSync(process.execPath, [CHECKER, 'HEAD~1'], { cwd: dir, encoding: 'utf8' });
  const hits = [...run.stderr.matchAll(/^(\S+):(\d+) (\[[\w-]+\])/gm)].map(([, file, line, rule]) => ({ file, line, rule }));
  return { status: run.status, hits, output: run.stdout + run.stderr };
}

const writeLines = (files) => (dir) => {
  for (const [file, ...lines] of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), `${lines.join('\n')}\n`);
  }
};

test('every harness rule has a violation case', () => {
  const ids = [...rules.boundaries, ...rules.banPatterns].map((rule) => rule.id);
  assert.deepEqual(Object.keys(VIOLATIONS).sort(), [...ids, 'no-debug-leftover'].sort());
});

test('each rule catches its violation', () => {
  const { status, hits, output } = check(writeLines(Object.values(VIOLATIONS)));
  assert.equal(status, 1, output);
  const expected = Object.entries(VIOLATIONS).flatMap(([id, [file, ...lines]]) => lines.map((_, i) => `${file}:${i + 1} [${id}]`));
  assert.deepEqual([...new Set(hits.map((h) => `${h.file}:${h.line} ${h.rule}`))].sort(), expected.sort());
});

test('code that follows the rules passes', () => {
  const { status, output } = check(writeLines(ALLOWED));
  assert.equal(status, 0, output);
  assert.match(output, new RegExp(`${ALLOWED.flatMap(([, ...lines]) => lines).length} added line`));
});

test('the repository only has its known violations', () => {
  const files = execFileSync('git', ['ls-files', '-z', 'backend/src', 'frontend/src'], { cwd: ROOT, encoding: 'utf8' });
  const { hits } = check((dir) => {
    const present = files.split('\0').filter((file) => file && existsSync(path.join(ROOT, file)));
    for (const file of present) cpSync(path.join(ROOT, file), path.join(dir, file));
  });
  assert.deepEqual([...new Set(hits.map((h) => `${h.file} ${h.rule}`))].sort(), KNOWN_VIOLATIONS);
});

test('Java boundaries match LayeringArchitectureTest', () => {
  const source = readFileSync(path.join(ROOT, 'backend/src/test/java/com/roomate/app/LayeringArchitectureTest.java'), 'utf8');
  const inJava = [...source.matchAll(/new Rule\("([\w.]+)", "([\w.]+)"\)/g)].map(([, from, to]) => `${from} -> ${to}`);
  const layers = readdirSync(path.join(ROOT, JAVA), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const inHarness = layers.flatMap((from) =>
    [...layers, 'service.implementation']
      .filter((to) => rules.boundaries.some((b) => new RegExp(b.from).test(`${JAVA}/${from}/Foo.java`) && new RegExp(b.disallowImport).test(`com.roomate.app.${to}.Foo`)))
      .map((to) => `${from} -> ${to}`)
  );
  // A ban on a package covers its subpackages, so the narrower pair is redundant.
  const minimal = (pairs) => pairs.filter((pair) => !pairs.some((other) => pair.startsWith(`${other}.`))).sort();
  assert.deepEqual(minimal(inHarness), minimal(inJava));
});
