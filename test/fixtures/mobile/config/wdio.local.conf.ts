import { config as base } from './wdio.shared.conf';

export const config: WebdriverIO.Config = {
  ...base,
  port: 4723,
  services: ['appium'],
  capabilities: [
    {
      platformName: 'Android',
      'appium:automationName': 'UiAutomator2',
      'appium:app': process.env.APP_PATH,
    },
  ],
};
