// Tailwind config for the app build (scripts/build-www.mjs). The website keeps using the
// Play CDN in index.html with its default settings, so this stays at the defaults too.
module.exports = {
  content: ['./index.html', './js/**/*.js'],
};
