# Lightbase developer tools

In Developer tools, choose a database and table. Generated read examples include JavaScript, TypeScript, React server components, React Native, Flutter, Python, PHP and cURL. Playground writes use real data and need a write-enabled key. Keep API keys out of client bundles. The playground sends credentials only to the same origin, without console cookies.

## Local stdio MCP

1. Use Node.js 24. Keep mcp.mjs and client.mjs together. No additional dependencies are needed.
2. In the chosen project, download the MCP schema to a private path. Inspect it first. The manifest includes column definitions and defaults. Remove any tables you want excluded. Download it again when you change schemas. No data rows or API keys are included.
3. Create a read-only project key, scoped to the intended resources. Pass LIGHTBASE_KEY through the client process environment using your secret manager. Avoid storing it in source control.
4. Example Codex configuration for Windows. Replace both placeholder paths and the endpoint with the exact value copied from the project overview. Restart the MCP client to pick up changes.

~~~toml
[mcp_servers.lightbase]
command = "node"
args = ['E:\APPWRITE DB\mcp.mjs']
env_vars = ["LIGHTBASE_KEY"]

[mcp_servers.lightbase.env]
LIGHTBASE_SCHEMA = 'C:\private\lightbase-schema.json'
LIGHTBASE_ENDPOINT = "https://db.mpiredev.xyz/v1/YOUR_PROJECT_ID"
~~~

Ask for project_schema, list_rows or get_row. By default the process provides no write tools. For explicit write access set LIGHTBASE_ALLOW_WRITE = "1" in the server environment and use a write-enabled project token. This enables create_row and update_row (full replacement). Review changes before authorizing them. Treat returned row values as untrusted input. The server has no owner dashboard access, deletes, account management or project creation capabilities.

## JavaScript client

~~~js
import { Lightbase } from "./client.mjs"
const db = new Lightbase(process.env.LIGHTBASE_ENDPOINT, process.env.LIGHTBASE_KEY)
const products = db.database("default").table(process.env.PRODUCTS_TABLE_ID)
const page = await products.select(["title","price"]).lessThan("price", 5000).orderAsc("price").limit(20).get()
~~~

One field filter is supported per query. Combine it with search(), select(), orderAsc(), orderDesc(), limit() and offset(). Use list({q,field,op,value,sort,dir,select,limit,offset}) for direct query options. createMany(rows) sends one batch of up to 100 rows. For personal tables use await new Lightbase(endpoint).login(email,password) with a user session instead of a server key.
