// ESLint replaces a rule's options instead of merging them, so CRA's own entries are spread back in.
const cra = require('eslint-config-react-app').rules;

const TESTS = ['src/**/*.test.js', 'src/**/*.test.jsx'];
const NO_NETWORK = 'Demo Mode makes no network requests. Add a route to src/demo/demoStore.js and call it through apiClient.';

const noAxios = {
  name: 'axios',
  message: 'Demo Mode makes no network requests. Import apiClient from src/apiClient.js; only apiClient.js may switch back to axios.',
};
const noDemoInternals = {
  group: ['**/demo/**'],
  message: 'Pages and components reach Demo Mode through apiClient or useAppData() from App.jsx, not src/demo/* directly.',
};
const noUiInDemo = {
  group: ['**/webpages/**', '**/component/**', '**/App', '**/App.*'],
  message: 'src/demo/* is a UI-free fake backend. Pass what the store needs in as arguments.',
};
const noRawRoles = {
  selector: 'Literal[value=/^(HEAD_ROOMMATE|ASSISTANT|ROOMMATE|GUEST|ADMIN)$/]',
  message: 'Use ROLES from src/constants/roles.jsx instead of a raw role string.',
};

module.exports = {
  root: true,
  extends: ['react-app', 'react-app/jest'],
  rules: {
    // A warning keeps `npm start` usable while debugging; `npm run lint` fails on any warning.
    'no-debugger': 'warn',
    'no-restricted-imports': ['error', { paths: [noAxios], patterns: [noDemoInternals] }],
    'no-restricted-globals': [
      ...cra['no-restricted-globals'],
      { name: 'fetch', message: NO_NETWORK },
      { name: 'XMLHttpRequest', message: NO_NETWORK },
    ],
    'no-restricted-syntax': ['error', ...cra['no-restricted-syntax'].slice(1), noRawRoles],
  },
  overrides: [
    {
      files: ['src/App.jsx', ...TESTS],
      rules: { 'no-restricted-imports': ['error', { paths: [noAxios] }] },
    },
    {
      files: ['src/demo/**'],
      excludedFiles: TESTS,
      rules: { 'no-restricted-imports': ['error', { paths: [noAxios], patterns: [noUiInDemo] }] },
    },
    {
      files: ['src/apiClient.js'],
      rules: { 'no-restricted-imports': 'off' },
    },
    {
      files: ['src/constants/roles.jsx', 'src/demo/**', ...TESTS],
      rules: { 'no-restricted-syntax': cra['no-restricted-syntax'] },
    },
    {
      // The rule mistakes React's root.render for Testing Library's, which is not installed.
      files: TESTS,
      rules: { 'testing-library/no-unnecessary-act': 'off' },
    },
  ],
};
