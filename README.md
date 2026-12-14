# keyethewizard.github.io
A powerful website.

## Run the site

This site uses a self-hosted Node.js server for local accounts, sign-in, and comments. GitHub Pages serves static files only and cannot run the account or comment APIs.

1. Install Node.js 18 or newer.
2. Run `npm start`.
3. Open `http://localhost:3000`.

Accounts and comments are stored in the ignored `data/` directory. Back up this directory to retain them. Sessions are held in memory, so users need to sign in again after a server restart. For production, run the server behind HTTPS, set `NODE_ENV=production`, and set `PUBLIC_ORIGIN` to the site's exact origin (for example, `https://example.com`).
