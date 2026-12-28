// The browser tests: test/browser/*.spec.mjs, on the built site.
//   BROWSER=path  another browser than Brave (CI: Chrome). Playwright downloads none.
//   HEADLESS=1    no windows: a window would also get events from the machine's own cursor
//   ANGLE=swiftshader  software GL, for machines with no GPU
//   SLOW=n        n times more time for everything
//   JOBS=n        how many browsers at once (default: 2, so the computer stays usable)
import { defineConfig } from '@playwright/test';

const { BROWSER = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', HEADLESS, ANGLE, SLOW = 1, JOBS = 2 } = process.env;

export default defineConfig({
  testDir: 'test/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // a test that fails now and then has found something
  workers: +JOBS,
  timeout: 240_000 * SLOW,
  reporter: [['list', { printSteps: true }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: null, // the window's own size; some tests change it
    headless: !!HEADLESS,
    launchOptions: {
      executablePath: BROWSER,
      args: ['--window-size=1280,900', '--disable-extensions', ...(ANGLE ? [`--use-angle=${ANGLE}`, '--enable-unsafe-swiftshader'] : [])],
    },
  },
});
