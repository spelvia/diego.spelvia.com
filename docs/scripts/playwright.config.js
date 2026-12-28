// Only for screenshots.mjs, see there.
import base from '../../playwright.config.js';

export default { ...base, testDir: '.', testMatch: 'screenshots.mjs', outputDir: '../../test-results' };
