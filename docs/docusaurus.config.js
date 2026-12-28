// @ts-check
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
  url: 'https://docs.pandora.frandika.com',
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
  themeConfig: /** @type {import('@docusaurus/preset-classic').ThemeConfig} */ ({
    colorMode: { defaultMode: 'light', disableSwitch: true, respectPrefersColorScheme: false },
    navbar: { title: 'Pandora docs', items: [
      { to: '/ide/tour', label: 'IDE mode', position: 'right' },
      { to: '/shortcuts', label: 'Shortcuts', position: 'right' },
      { href: 'https://github.com/jovanfrandika/pandorabox', label: 'Pandorabox', position: 'right' },
      { href: 'https://pandora.frandika.com', label: 'Open Pandora', position: 'right' },
    ] },
    footer: { style: 'light', copyright: 'Made by <a href="https://jovan.frandika.com">Jovan Frandika</a>. Sample photos: raw.pixls.us, CC0.' },
    prism: { theme },
    tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
  }),
};
