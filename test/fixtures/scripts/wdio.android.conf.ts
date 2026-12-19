export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./test/specs/**/*.ts'],
  framework: 'mocha',
  services: [['browserstack', {}]],
  capabilities: [{ platformName: 'Android', 'appium:platformVersion': process.env.ANDROID_PLATFORM_VERSION }],
};
