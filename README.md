# Zain#10 Productions Quiz — Render-ready

This version replaces local SQLite with PostgreSQL so challenge/player data can persist in a hosted database.

## Deploy
1. Put this project in a GitHub repository.
2. In Render, create a Web Service from the repo, or use the included `render.yaml`.
3. Create/connect a Render Postgres database.
4. Set environment variables:
   - ADMIN_USERNAME = Saudah
   - ADMIN_PASSWORD = Zain 2009
   - SESSION_SECRET = a long random value
   - BASE_URL = your Render URL
5. Build command: `npm install`
6. Start command: `npm start`

The app binds to `0.0.0.0` and uses the `PORT` supplied by Render.

## Public flow
Home -> Create -> select exactly 20 -> publish -> share link -> friends play -> results stored -> admin sees activity.

## Admin
Tap the Zain#10 Productions branding five times on the homepage. Then log in with the configured admin credentials.

For production, change the initial admin password after first setup and keep credentials only in Render environment variables.
