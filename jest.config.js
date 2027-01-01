// The HTML parsers pageText.ts uses ship only as ES modules, which Node loads
// but Jest can't, so Jest compiles them
const ESM_PACKAGES = [
  'boolbase',
  'css-select',
  'css-what',
  'dom-serializer',
  'domelementtype',
  'domhandler',
  'domutils',
  'entities',
  'nth-check',
  'parse5',
  'parse5-htmlparser2-tree-adapter',
].join('|');

module.exports = {
  maxWorkers: '50%',
  openHandlesTimeout: 5000,
  workerIdleMemoryLimit: '512MB',
  projects: [
    // Backend tests (Node.js environment)
    {
      displayName: 'backend',
      preset: 'ts-jest',
      testEnvironment: 'node',
      roots: ['<rootDir>/tests/backend', '<rootDir>/tests/integration'],
      testMatch: ['**/backend/**/*.test.ts', '**/integration/**/*.test.ts'],
      transform: {
        '^.+\\.ts$': 'ts-jest',
        [`/node_modules/(${ESM_PACKAGES})/.+\\.js$`]: [
          'ts-jest',
          {
            diagnostics: false,
            tsconfig: { allowJs: true, module: 'commonjs', target: 'ES2022' },
          },
        ],
      },
      transformIgnorePatterns: [`/node_modules/(?!(${ESM_PACKAGES})/)`],
      collectCoverageFrom: [
        'src/backend/**/*.ts',
        'src/server.ts',
        'src/shared/**/*.ts',
        '!src/**/*.d.ts',
        '!src/**/*.test.ts',
        '!src/**/*.spec.ts'
      ],
      // setupFiles runs before setupFilesAfterEnv and before any test module is
      // imported — required so DATA_DIR is redirected away from the real data/
      // directory before src/server.ts runs its import-time side effects.
      setupFiles: ['<rootDir>/tests/setupEnv.ts'],
      setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
      testTimeout: 10000,
      clearMocks: true,
      restoreMocks: true
    },
    // Frontend tests (jsdom environment for React)
    {
      displayName: 'frontend',
      preset: 'ts-jest',
      testEnvironment: 'jsdom',
      roots: ['<rootDir>/tests/frontend'],
      testMatch: ['**/frontend/**/*.test.tsx', '**/frontend/**/*.test.ts'],
      transform: {
        '^.+\\.(ts|tsx)$': ['ts-jest', {
          tsconfig: 'tsconfig.test.json'
        }],
      },
      collectCoverageFrom: [
        'src/renderer/**/*.ts',
        'src/renderer/**/*.tsx',
        '!src/renderer/index.tsx',
        '!src/**/*.d.ts',
        '!src/**/*.test.ts',
        '!src/**/*.test.tsx',
        '!src/**/*.spec.ts'
      ],
      setupFilesAfterEnv: ['<rootDir>/tests/setupReact.ts'],
      moduleNameMapper: {
        '\\.(css|less|scss|sass)$': 'identity-obj-proxy'
      },
      testTimeout: 10000,
      clearMocks: true,
      restoreMocks: true
    }
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/*.test.{ts,tsx}',
    '!src/**/*.spec.{ts,tsx}',
    '!src/renderer/index.tsx'
  ],
  coverageThreshold: {
    global: {
      branches: 60,
      functions: 65,
      lines: 73,
      statements: 72
    }
  }
};