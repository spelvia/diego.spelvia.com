// Docusaurus asks for html-minifier-terser, which has security holes and no fixed version.
// It only made the pages a little smaller, so they now stay as they are. The same as
// Docusaurus's SKIP_HTML_MINIFICATION=true, but without the package installed.
// Can go, with its two lines in ../package.json, once Docusaurus uses something else.
exports.minify = async (html) => html;
