import { ENV } from './configs/envConfig';
import WdioSlackReporter from './services/WdioSlackReporter';

export const config: WebdriverIO.Config = {
  runner: 'local',
  user: ENV.BROWSERSTACK_USERNAME,
  specs: ['./test/features/**/*.feature'],
  framework: 'cucumber',
  services: ['browserstack'],
  autoCompileOpts: { tsNodeOpts: { require: ['tsconfig-paths/register'] } },
  capabilities: [{ platformName: 'Android', 'appium:app': ENV.BS_APP_ID }],
  reporters: ['spec', [WdioSlackReporter, {}]],
  cucumberOpts: {
    require: ['./test/steps/**/*.ts'],
    timeout: 600000,
  },
};
