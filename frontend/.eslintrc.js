// ESLint replaces a rule's options instead of merging them, so CRA's own entries are spread back in.
const cra = require('eslint-config-react-app').rules;

const TESTS = ['src/**/*.test.js', 'src/**/*.test.jsx'];
const NO_NETWORK = 'Demo Mode makes no network requests. Add a route to src/demo/demoStore.js and call it through apiClient.';

const noAxios = {
  name: 'axios',
  message: 'Demo Mode makes no network requests. Import apiClient from src/apiClient.js; only apiClient.js may switch back to axios.',
};
const noAxiosFiles = { group: ['axios/*'], message: noAxios.message };
const noDemoInternals = {
  group: ['**/demo/**'],
  message: 'Pages and components reach Demo Mode through apiClient or useAppData() from App.jsx, not src/demo/* directly.',
};
const noUiInDemo = {
  group: ['**/webpages/**', '**/component/**', '**/App', '**/App.*'],
  message: 'src/demo/* is a UI-free fake backend. Pass what the store needs in as arguments.',
};
const ROLE_NAMES = '/^(HEAD_ROOMMATE|ASSISTANT|ROOMMATE|GUEST|ADMIN)$/';
const noRawRoles = {
  selector: `:matches(Literal[value=${ROLE_NAMES}], TemplateElement[value.raw=${ROLE_NAMES}])`,
  message: 'Use ROLES from src/constants/roles.jsx instead of a raw role string.',
};

// no-restricted-imports only sees static imports. Selectors cannot contain a literal slash, hence \\u002F.
const dynamicImport = (source, { message }) => ({
  selector: `:matches(ImportExpression[source.value=/${source}/], CallExpression[callee.name="require"][arguments.0.value=/${source}/])`,
  message,
});
const noDynamicAxios = dynamicImport('^axios(\\u002F|$)', noAxios);
const noDynamicDemo = dynamicImport('\\u002Fdemo\\u002F', noDemoInternals);
const noDynamicUi = dynamicImport('(^|\\u002F)(webpages|component)\\u002F|(^|\\u002F)App(\\.jsx?)?$', noUiInDemo);

const restrictSyntax = (...entries) => ['error', ...cra['no-restricted-syntax'].slice(1), ...entries];

module.exports = {
  root: true,
  extends: ['react-app', 'react-app/jest'],
  rules: {
    // A warning keeps `npm start` usable while debugging; `npm run lint` fails on any warning.
    'no-debugger': 'warn',
    'no-restricted-imports': ['error', { paths: [noAxios], patterns: [noAxiosFiles, noDemoInternals] }],
    'no-restricted-globals': [
      ...cra['no-restricted-globals'],
      { name: 'fetch', message: NO_NETWORK },
      { name: 'XMLHttpRequest', message: NO_NETWORK },
    ],
    'no-restricted-properties': [
      ...cra['no-restricted-properties'],
      ...['window', 'globalThis'].flatMap((object) =>
        ['fetch', 'XMLHttpRequest'].map((property) => ({ object, property, message: NO_NETWORK }))
      ),
    ],
    'no-restricted-syntax': restrictSyntax(noRawRoles, noDynamicAxios, noDynamicDemo),
  },
  overrides: [
    {
      files: ['src/App.jsx', ...TESTS],
      rules: { 'no-restricted-imports': ['error', { paths: [noAxios], patterns: [noAxiosFiles] }] },
    },
    {
      files: ['src/App.jsx'],
      rules: { 'no-restricted-syntax': restrictSyntax(noRawRoles, noDynamicAxios) },
    },
    {
      files: ['src/demo/**'],
      excludedFiles: TESTS,
      rules: { 'no-restricted-imports': ['error', { paths: [noAxios], patterns: [noAxiosFiles, noUiInDemo] }] },
    },
    {
      files: ['src/apiClient.js'],
      rules: { 'no-restricted-imports': 'off', 'no-restricted-syntax': restrictSyntax(noRawRoles) },
    },
    {
      files: ['src/constants/roles.jsx'],
      rules: { 'no-restricted-syntax': restrictSyntax(noDynamicAxios, noDynamicDemo) },
    },
    {
      files: ['src/demo/**'],
      rules: { 'no-restricted-syntax': restrictSyntax(noDynamicAxios, noDynamicUi) },
    },
    {
      // Tests stub window.fetch and window.XMLHttpRequest to assert that nothing calls them.
      files: TESTS,
      rules: {
        'no-restricted-properties': cra['no-restricted-properties'],
        'no-restricted-syntax': restrictSyntax(noDynamicAxios),
      },
    },
    {
      // The rule mistakes React's root.render for Testing Library's, which is not installed.
      files: TESTS,
      rules: { 'testing-library/no-unnecessary-act': 'off' },
    },
  ],
};
