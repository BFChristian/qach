import { config as base } from './wdio.shared.conf';

export const config: WebdriverIO.Config = {
  ...base,
  user: process.env.BROWSERSTACK_USERNAME,
  key: process.env.BROWSERSTACK_ACCESS_KEY,
  services: [['browserstack', { app: process.env.BS_APP_URL }]],
  capabilities: [
    {
      platformName: 'android',
      'bstack:options': { deviceName: 'Google Pixel 8', appVersion: process.env.APP_VERSION },
    },
  ],
};
