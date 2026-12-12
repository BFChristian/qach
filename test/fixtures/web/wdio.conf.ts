export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./features/**/*.feature'],
  capabilities: [{ browserName: 'chrome' }],
  framework: 'cucumber',
  reporters: ['spec', ['allure', { outputDir: 'allure-results' }]],
  cucumberOpts: { require: ['./step-definitions/**/*.ts'] },
};
