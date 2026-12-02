/**
 * Nest 12 为 ESM-only 包，Jest 需跑在 ESM 模式：
 * 运行时带 --experimental-vm-modules（见 package.json 的 test 脚本）。
 */
/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  rootDir: '.',
  testRegex: '.*\\.(e2e-)?spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true, tsconfig: 'tsconfig.test.json' }],
  },
  moduleNameMapper: {
    // ESM 产物的相对导入带 .js 后缀，映射回源码 .ts
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};
