import globals from 'globals';
export default [{
  files: ['**/*.js'],
  languageOptions: { globals: globals.node },
  rules: { 'no-undef': 'error', 'no-unreachable': 'error', 'no-dupe-keys': 'error' },
}];
