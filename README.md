<p align="center"><img src="docs/mark.svg" width="76" alt=""></p>
<h1 align="center">OpenDB</h1>
<p align="center"><strong>A self-hosted backend for developers running multiple apps.</strong></p>
<p align="center">
  <a href="https://devzshaman.github.io/openDB/#install">Quick start</a> &nbsp; | &nbsp;
  <a href="https://devzshaman.github.io/openDB/">Documentation</a> &nbsp; | &nbsp;
  <a href="https://github.com/DevzShaman/openDB/releases/latest">Latest release</a> &nbsp; | &nbsp;
  <a href="LICENSE">ISC license</a>
</p>

[![OpenDB project overview showing the Orchard Market demo, its database and project tools](docs/overview.png)](https://devzshaman.github.io/openDB/#tour)

<p align="center"><a href="https://devzshaman.github.io/openDB/#tour"><strong>Watch the 40-second product tour</strong></a> &nbsp; | &nbsp; <a href="https://github.com/DevzShaman/openDB/releases/download/v2.3.0/OpenDB_ad_1080p_captions.mp4">Download with captions</a> &nbsp; | &nbsp; <a href="https://github.com/DevzShaman/openDB/releases/download/v2.3.0/OpenDB_ad_source.zip">Editable source</a></p>

OpenDB gives you one private console for your apps. Each project has its own tables, file buckets, users and API keys. Run it locally with SQLite or deploy it on Node.js and MySQL.

The console has one owner and no public signup. App users sign in to their own project. All projects share one physical database. OpenDB does not provide team workspaces or realtime subscriptions.

## Quick start

Install Git and Node.js 24, then run these commands in a fresh terminal.

```sh
git clone https://github.com/DevzShaman/openDB.git
cd openDB
npm ci
npm run build
npm test
```

The build checks the server entry point. Tests run against an in-memory database. For the optional browser test on Windows, set UI_TEST=1 with Microsoft Edge installed.

Choose an owner password of at least 14 characters and at most 72 bytes. Use the same credentials each time you start the server.

<details open>
<summary>macOS or Linux with Bash</summary>

```bash
export LOCAL_SQLITE=1
read -r -p "Owner email: " OWNER_EMAIL
read -rs -p "Owner password: " OWNER_PASSWORD
echo
export OWNER_EMAIL OWNER_PASSWORD
npm start
```
</details>

<details>
<summary>Windows PowerShell</summary>

```powershell
$env:LOCAL_SQLITE = '1'
$env:OWNER_EMAIL = Read-Host 'Owner email'
$secret = Read-Host 'Owner password' -AsSecureString
$env:OWNER_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
npm start
```
</details>

Open [the local console](http://127.0.0.1:3000) and [create your first project](https://devzshaman.github.io/openDB/#setup). Local data stays in `local.sqlite`. Stop the server and close the terminal when you finish.

## Explore the console

| Tool | What you can do |
| --- | --- |
| [Table editor](docs/products.png) | Double-click a cell to edit it. Press Enter to save or Escape to cancel. |
| SQL editor | Run one read-only SELECT query within a database. Joins and writes are disabled. |
| [Schema designer](docs/schema.png) | Inspect column types and arrange tables. Your browser saves the layout. |
| Branches | Copy a schema or include data to test changes separately. Compare schemas before applying changes manually. |
| Advisors | Check project settings and identify gaps in backup coverage. |
| Observability | Review latency and HTTP errors across up to 5,000 recent API requests. |

Branches share project-level permissions. A data copy omits row ownership. Use project cloning for cross-database references and file links. Branches do not merge automatically.

## Connect your app

Copy [client.mjs](client.mjs) into your Node.js server project. Set `OPENDB_ENDPOINT` to the full project URL from the overview. Set `OPENDB_KEY` to an expiring, read-only key scoped to the table and `TABLE_ID` to its ID.

```js
import { OpenDB } from './client.mjs'

const { OPENDB_ENDPOINT, OPENDB_KEY, TABLE_ID } = process.env
const db = new OpenDB(OPENDB_ENDPOINT, OPENDB_KEY)
const products = db.table(TABLE_ID)

console.log(await products.list())
console.log(await products.equal('title', 'Apple').limit(10).get())
```

Keep server keys out of browsers, mobile apps and Git. Use a trusted server for privileged requests. For personal rows, enable user access on the table and use a project user session.

### API reference

| Task | JavaScript SDK |
| --- | --- |
| Select a logical database | `db.database(databaseId).table(tableId)` |
| Read a row | `products.get(rowId)` |
| Create a row | `products.create(data)` |
| Replace a row | `products.update(rowId, fullRow)` |
| Delete a row | `products.remove(rowId)` |
| Upload a file | `db.bucket(bucketId).create({ name, base64 })` |
| Download a file | `db.bucket(bucketId).get(fileId)` |
| Start a user session | `await new OpenDB(endpoint).login(email, password)` |

For REST requests, send `Authorization: Bearer <token>`, `X-OpenDB: sdk` and `Content-Type: application/json`. All routes below start at `/v1/{projectId}`.

| Method | Path |
| --- | --- |
| POST | `/login` |
| GET, POST | `/tables/{tableId}/items` |
| GET, PUT, DELETE | `/tables/{tableId}/items/{rowId}` |
| GET, POST | `/databases/{databaseId}/tables/{tableId}/items` |
| GET, POST | `/buckets/{bucketId}/items` |
| GET, DELETE | `/buckets/{bucketId}/items/{fileId}` |

Use `?offset=100` to skip the first 100 entries. Writes require a key with write access or an authorized user session. Send all columns when replacing a row. The built-in database ID is `default`. You can rename additional databases and delete them when empty.

For local AI tools, follow the [MCP configuration guide](MCP.md). Start with a read-only key.

## Production deployment

Follow the [MySQL and Hostinger guide](https://devzshaman.github.io/openDB/#deploy). Use HTTPS and a dedicated MySQL user. Leave `LOCAL_SQLITE` unset. Local records do not transfer automatically.

| Environment variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production`. |
| `OWNER_EMAIL`, `OWNER_PASSWORD` | Set the console owner's credentials. |
| `DB_HOST`, `DB_PORT` | Use the internal MySQL host and port, usually 3306. |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Include any prefixes assigned by your host. |
| `DATABASE_URL` | Alternatively, supply a `mysql://` connection URL instead of individual database settings. |

### Optional settings

| Variable | Purpose |
| --- | --- |
| `OWNER_TOTP_SECRET` | Enable authenticator verification with a Base32 secret. Enroll your authenticator first. |
| `SMTP_URL`, `SMTP_FROM` | Configure outgoing mail. Set `LOGIN_ALERTS=1` for owner sign-in alerts. |
| `GOOGLE_CLIENT_ID` | Verify Google ID tokens for existing accounts. Enable the provider per project. |
| `WEBHOOK_URLS`, `WEBHOOK_SECRET` | List trusted HTTPS destinations separated by commas. Verify the HMAC SHA256 signature in `X-OpenDB-Signature` against the raw body. |
| `UPLOAD_MB` | Set the file size limit. The default is 2 MB and the maximum is 10 MB. Check the MySQL packet limit. |
| `SHARE_SECRET` | Set a dedicated signing secret for one-hour file links. |

### Backups and upgrades

Export the full MySQL database, including file blobs, and test a restore before upgrading. Project snapshots exclude accounts, ownership, keys and secrets. Scheduled backups require the Node.js process to be running.

Keep the previous release and environment settings. Deploy against the same database, then check project counts, files and a read-only API request. Changing `OWNER_PASSWORD` and restarting invalidates owner sessions. Rotate project keys separately.

## Support and license

[Report a bug](https://github.com/DevzShaman/openDB/issues) with the OpenDB version, runtime and steps to reproduce it. Remove credentials, personal data and private project URLs from logs and screenshots.

OpenDB is distributed under the [ISC license](LICENSE).
