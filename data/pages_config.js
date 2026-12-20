/**
 * pages_config.js - Page Visibility Configuration
 * ================================================
 * Set any page to `false` to hide it from the navbar, home hero buttons,
 * and block direct/SPA access (redirects cleanly to Home).
 * Set to `true` to show the page again.
 */

window.PAGES_CONFIG = {
    home: true,
    updates: false,
    bar: true,
    minecraft: false,
    games: true,

    // Minecraft sub-pages (also automatically hidden when `minecraft` is false)
    builds: false,
    resourcePack: false,
    timeline: false
};
