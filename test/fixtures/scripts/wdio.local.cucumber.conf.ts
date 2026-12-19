import { ENV } from './configs/envConfig';
import WdioSlackReporter from './services/WdioSlackReporter';

// Corre en el emulador local. Para la nube, ver @wdio/browserstack-service en la otra conf.
export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./test/features/**/*.feature'],
  framework: 'cucumber',
  services: ['appium'],
  capabilities: [
    {
      platformName: 'Android',
      'appium:platformVersion': ENV.ANDROID_DEVICE_PLATFORM_VERSION,
      'appium:app': ENV.APK_PATH,
    },
  ],
  reporters: ['spec', [WdioSlackReporter, {}]],
  cucumberOpts: { require: ['./test/steps/**/*.ts'] },
};
