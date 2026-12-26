# keyethewizard.github.io
A powerful website.

## Run the site

This site uses a self-hosted Node.js server for local accounts, sign-in, and comments. GitHub Pages serves static files only and cannot run the account or comment APIs.

1. Install Node.js 18 or newer.
2. Run `npm start`.
3. Open `http://localhost:3000`.

Accounts and comments are stored in the ignored `data/` directory. Back up this directory to retain them. Sessions are held in memory, so users need to sign in again after a server restart. For production, run the server behind HTTPS, set `NODE_ENV=production`, and set `PUBLIC_ORIGIN` to the site's exact origin (for example, `https://example.com`).

## Supabase authentication and likes

The GitHub Pages version uses Supabase for account authentication and page likes:

1. In Supabase, open SQL Editor and run `supabase.sql`. Its auth trigger automatically creates a profile row with the signup username and avatar for each new account.
2. In Authentication > URL Configuration, add the site URL (for example `https://keyethewizard.github.io`) to allowed redirect URLs.
3. Enable Email/Password authentication in Authentication > Providers.
4. Use the public anon/publishable key only in browser configuration. Never add a Supabase service-role key to this repository.
