// ─────────────────────────────────────────────────────────────
//  Niyaz booking – the one file you edit after setup.
// ─────────────────────────────────────────────────────────────
window.NIYAZ_CONFIG = {
  // Paste the Web App URL from Apps Script (Deploy › Manage deployments).
  // It looks like: https://script.google.com/macros/s/AKfy.../exec
  apiUrl: 'PASTE_YOUR_WEB_APP_URL_HERE',

  // Optional: the public address of this website. Leave blank to use the
  // address the host page is opened from, e.g. https://you.github.io/niyaz-booking/
  siteUrl: '',

  // How often (seconds) the host pages check for guest updates.
  refreshSeconds: 20
};
