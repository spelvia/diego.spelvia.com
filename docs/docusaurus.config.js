// @ts-check
import { fileURLToPath } from 'node:url';

// Code in the colours of Pandora's own editor.
const theme = {
  plain: { color: '#111110', backgroundColor: '#fbfaf7' },
  styles: [
    { types: ['comment'], style: { color: '#77756e', fontStyle: 'italic' } },
    { types: ['key', 'atrule'], style: { fontWeight: '600' } },
    { types: ['number', 'boolean'], style: { color: '#9a4310' } },
    { types: ['string'], style: { color: '#3d6b2f' } },
    { types: ['punctuation', 'operator'], style: { color: '#55534d' } },
  ],
};

/** @type {import('@docusaurus/types').Config} */
export default {
  title: 'Pandora docs',
  tagline: 'A photo editor that never uploads your photos.',
  favicon: 'favicon.svg',
  url: 'https://docs.pandora.spelvia.com',
  baseUrl: '/',
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: { format: 'detect', hooks: { onBrokenMarkdownLinks: 'throw', onBrokenMarkdownImages: 'throw' } },
  presets: [['classic', /** @type {import('@docusaurus/preset-classic').Options} */ ({
    docs: { path: 'content', routeBasePath: '/', sidebarPath: './sidebars.js' },
    blog: false, pages: false,
    theme: { customCss: './src/css/custom.css' },
  })]],
  plugins: [
    // The code to play with runs the app's engine, see src/engine-bytes.js.
    () => ({ name: 'pandora-app-code', configureWebpack: (config) => {
      // The app's code as it is. The rewriting for old browsers takes shortcuts, such as
      // [...map.values()] as a list with one thing in it, and it would no longer do what the app does.
      const app = fileURLToPath(new URL('../src/', import.meta.url)), rules = config.module.rules.filter((r) => typeof r?.exclude === 'function');
      if (rules.length !== 1) throw new Error('Docusaurus changed: which rule rewrites JavaScript?');
      const { exclude } = rules[0];
      rules[0].exclude = (path) => path.startsWith(app) || exclude(path);
      return { resolve: { alias: { '#engine-bytes': fileURLToPath(new URL('./src/engine-bytes.js', import.meta.url)) } } };
    } }),
  ],
  themeConfig: /** @type {import('@docusaurus/preset-classic').ThemeConfig} */ ({
    colorMode: { defaultMode: 'light', disableSwitch: true, respectPrefersColorScheme: false },
    navbar: { title: 'Pandora docs', items: [
      { to: '/ide/tour', label: 'IDE mode', position: 'right' },
      { to: '/shortcuts', label: 'Shortcuts', position: 'right' },
      { href: 'https://github.com/spelvia/pandorabox', label: 'Pandorabox', position: 'right' },
      { href: 'https://pandora.spelvia.com', label: 'Open Pandora', position: 'right' },
    ] },
    footer: { style: 'light', copyright: 'Made by <a href="https://jovan.frandika.com">Jovan Frandika</a>. Sample photos: raw.pixls.us, CC0.' },
    prism: { theme },
    tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
  }),
};
