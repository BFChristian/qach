export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['../test/features/**/*.feature'],
  framework: 'cucumber',
  reporters: ['spec', ['allure', { outputDir: 'allure-results' }]],
  cucumberOpts: {
    require: ['./test/steps/**/*.ts'],
    timeout: 60000,
  },
};
