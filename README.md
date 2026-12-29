# openDB

[Installation](https://devzshaman.github.io/openDB/#install) | [Setup](https://devzshaman.github.io/openDB/#setup) | [Releases](https://github.com/DevzShaman/openDB/releases) | [ISC license](LICENSE)

![OpenDB](public/opendb.png)

Private console for one owner. Each project has its own logical tables, buckets, keys and optional owner-created app accounts. All projects share one physical MySQL database. No console signup, billing, teams or realtime service.

## Deploy to Hostinger Business

1. In hPanel create a Node.js web app on a dedicated domain or subdomain with HTTPS. Choose file upload and select the supplied ZIP. Keep the app source outside any separately served static directory.
2. Choose Express, Node.js 24, npm, project root ".", entry file server.js, build command npm run build and start command npm start where prompted. No static output directory is required. The server reads PORT from the host.
3. Create an empty MySQL database and a dedicated user with privileges on that database. In the Node.js environment settings enter the following values before starting the app. If hPanel has already connected a database, keep its DB_* values.

| Variable | Value |
| --- | --- |
| NODE_ENV | production |
| OWNER_EMAIL | Your login email |
| OWNER_PASSWORD | A unique random password from your password manager, preferably 32 ASCII characters (14 characters minimum, 72 bytes maximum) |
| DB_HOST | localhost or the internal host supplied by hPanel |
| DB_PORT | 3306 unless specified otherwise |
| DB_NAME | Full database name including prefix |
| DB_USER | Full database username including prefix |
| DB_PASSWORD | Database password |

4. Deploy or restart. The first startup creates four lb_ tables automatically. Check deployment logs for missing variables or SQL errors. Never enable LOCAL_SQLITE on hosting. Disable any page cache for this subdomain.
5. Visit the HTTPS URL. Sign in, create a project and a table, add a test row, refresh and verify persistence. Sign out and check that /admin/projects returns 401. Test a read-only key before connecting a real application.
6. Back up the MySQL database regularly including file blobs. Protect backups as secrets. Rotate the dashboard password by changing OWNER_PASSWORD and restarting. This invalidates owner sessions. Revoke project keys in the console separately. Sessions expire after 12 hours.

The login page is reachable over the internet. Only the owner gets console access. For a network-private login page add a reverse proxy access policy for the console and /admin routes. The app uses a shared 12 attempts/minute login limit across all accounts per process. Review abuse protection before inviting app users.

## Local development

Use Node 24 and npm ci. Set OWNER_EMAIL and OWNER_PASSWORD in the terminal environment. In PowerShell set $env:LOCAL_SQLITE='1' then run npm start and visit http://127.0.0.1:3000. Local data stays in local.sqlite. npm test uses a disposable in-memory database. Set UI_TEST=1 to include the headless Edge workflow on Windows.

## Connect an application

Copy the endpoint from Project overview and table ID from Databases. Copy client.mjs into your server project. Use a read-only project key unless writes are required.

~~~js
import { OpenDB } from './client.mjs'
const db = new OpenDB(process.env.OPENDB_ENDPOINT, process.env.OPENDB_KEY)
const products = db.table(process.env.TABLE_ID)
const rows = await products.list()
console.log(rows)
~~~

For a write-enabled key and the default example columns use await products.create({title:'Apple',price:3,active:true}). Other methods include get(id), update(id, fullRow), remove(id) and list(offset). Files use db.bucket(id).create({name,base64}) and get(id) returns an ArrayBuffer.

- Server keys access every table and bucket within their project. Never ship one to a browser or mobile client. Connect other websites through their server or a same-origin proxy. Cross-origin browser requests are disabled.
- Optional app users are created by the owner under Users. Call await new OpenDB(endpoint).login(email,password) for a user-scoped client. Only tables created with personal rows enabled allow these users to create and manage their own rows. Owner and key-created rows have no user owner. App users cannot access files or the dashboard. Deleting an account revokes its sessions but leaves its rows accessible to the owner.
- REST clients send Authorization Bearer credentials, Content-Type application/json and X-OpenDB set to sdk for writes. Routes relative to /v1/{projectId} include POST /login, GET and POST /tables/{id}/items, GET, PUT and DELETE /tables/{id}/items/{rowId}. Replace tables with buckets for files, omitting PUT.
- Lists return 100 entries per page using ?offset=100. Rows must include every column and fit in 64 KiB. Files are limited to 2 MiB each. The dashboard exports row values only. JSON import appends and can partially succeed. Use database backups for full recovery.
- This version uses fixed schemas after table creation, with string, number and boolean columns. It has no relationships, query filters or Appwrite SDK compatibility. Usage totals reflect stored payload sizes, excluding database overhead.

Hostinger can also supply DATABASE_URL (mysql:// format) in place of all DB_* variables.

## Multiple databases

Databases are logical namespaces within a project, sharing the existing MySQL connection and project key permissions. The built-in Default database (ID default) shows existing tables without moving, renaming or rewriting them. Existing clients, table IDs and /tables/{tableId}/items links still work. Database IDs are scoped to the project. Additional databases support rename and empty-only deletion.

In Databases choose Create database, then Create table. In the SDK use client.database(databaseId).table(tableId).list(). Explicit API URLs use /v1/{projectId}/databases/{databaseId}/tables/{tableId}/items and reject a mismatched database ID. For owner requests use POST /admin/{projectId}/databases with a name, then POST /admin/{projectId}/tables with databaseId, name and columns. Omit databaseId for Default.

Redeploy the full project including both server.js and app.js. No SQL migration or reset is required. Older releases do not display tables in new databases.

## OpenDB 2.0 production

Upload the entire release ZIP, preserving existing environment settings. The application creates new activity, schedule, snapshot, trash, index and configuration tables on startup. Keep the same MySQL database and owner credentials. No changes to existing table IDs or API URLs are required.

Backups are logical data archives, excluding accounts, user ownership, API keys and secrets. Restore to a new project and review permissions before use. Download copies separately and protect them. A full MySQL export is needed for complete recovery. Automatic backups depend on the Node process running. Security settings control project-wide requests per minute and browser origins. Keys support an expiry and a single database, table or bucket scope. Owner access is independent.

Optional server variables
- OWNER_TOTP_SECRET enables owner authenticator checks with a base32 secret. Enroll in your authenticator before enabling. Rotate OWNER_PASSWORD to invalidate existing sessions.
- SMTP_URL and SMTP_FROM enable mail. LOGIN_ALERTS=1 sends owner sign-in notifications. GOOGLE_CLIENT_ID enables ID token verification for existing accounts. Enable the corresponding providers per project. POST /v1/{projectId}/register, /code, /verify (email, code and optional newPassword), /google (idToken) and GET /me with a bearer session. Codes expire after five minutes and live in process memory.
- WEBHOOK_URLS accepts comma-separated trusted HTTPS destinations. Set WEBHOOK_SECRET for HMAC SHA256 over the raw body, sent in X-OpenDB-Signature. Delivery is best effort. Select the destination in Security. No row values are sent.
- UPLOAD_MB defaults to 2 and caps at 10. Keep below the host packet limit. SHARE_SECRET optionally replaces the owner password for signing one-hour downloads. Folders are labels. Preview uses sharp on supported image formats.
- See MCP.md for local tools. Server keys must stay out of client bundles.

## Studio 2.2
Open SQL editor for a restricted SELECT within one project database. Joins, writes and multiple statements are disabled. Schema designer saves node layout in your browser. Advisors runs metadata checks. Observability shows the latest 5,000 API requests in the selected window, including latency and HTTP errors. Inline editing uses double-click or Enter and checks the original cell before saving. Escape cancels. Branches create separate logical database copies with new IDs, sharing project-level keys. Schema-only is the default. Data copies omit row ownership. Cross-database references and file links require project cloning. Compare schemas before manually applying changes. Branches do not automatically merge.
