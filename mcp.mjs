import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { OpenDB } from "./client.mjs";
const env = { ...process.env };
for (const k of ["KEY", "ALLOW_WRITE", "SCHEMA", "ENDPOINT"])
  env["OPENDB_" + k] ??= env["LIGHTBASE_" + k];
const manifest = JSON.parse(
  readFileSync(env.OPENDB_SCHEMA, "utf8").replace(/^\uFEFF/, ""),
);
if (
  !env.OPENDB_KEY ||
  !env.OPENDB_ENDPOINT ||
  manifest.endpoint !== env.OPENDB_ENDPOINT
)
  throw Error("Missing key or mismatched manifest and endpoint");
const client = new OpenDB(env.OPENDB_ENDPOINT, env.OPENDB_KEY);
const tables = manifest.tables;
const str = { type: "string", minLength: 1 },
  row = { type: "object" },
  table = {
    ...str,
    ...(tables.length ? { enum: tables.map((t) => t.id) } : {}),
  };
const tools = [];
function add(name, description, properties, required, run, write = false) {
  tools.push({
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: !write,
      destructiveHint: write && name === "update_row",
      openWorldHint: false,
    },
    run,
  });
}
add(
  "project_schema",
  "Show configured project tables and columns from the local manifest.",
  {},
  [],
  () => ({ project: manifest.project, tables }),
);
add(
  "list_rows",
  "Read a page from a configured table.",
  {
    table,
    offset: { type: "integer", minimum: 0 },
    limit: { type: "integer", minimum: 1, maximum: 100 },
    q: str,
    sort: str,
    dir: { enum: ["asc", "desc"], type: "string" },
    field: str,
    op: {
      type: "string",
      enum: ["eq", "ne", "gt", "gte", "lt", "lte", "contains"],
    },
    value: str,
    select: str,
  },
  ["table"],
  (target, { table, ...params }) => target.list({ limit: 20, ...params }),
);
add(
  "get_row",
  "Read one row by ID.",
  { table, id: str },
  ["table", "id"],
  (target, a) => target.get(a.id),
);
if (env.OPENDB_ALLOW_WRITE === "1") {
  add(
    "create_row",
    "Insert a row into the selected table.",
    { table, data: row },
    ["table", "data"],
    (target, a) => target.create(a.data),
    true,
  );
  add(
    "update_row",
    "Replace the entire row with supplied fields.",
    { table, id: str, data: row },
    ["table", "id", "data"],
    (target, a) => target.update(a.id, a.data),
    true,
  );
}
async function invoke(params) {
  const tool = tools.find((t) => t.name === params?.name);
  const args = params?.arguments ?? {};
  if (!tool || !args || typeof args !== "object" || Array.isArray(args))
    throw Error("Unknown tool or arguments");
  const { properties, required } = tool.inputSchema;
  if (required.some((k) => !Object.hasOwn(args, k)))
    throw Error("Missing required field");
  for (const [key, value] of Object.entries(args)) {
    const spec = properties[key];
    if (
      !Object.hasOwn(properties, key) ||
      value === null ||
      Array.isArray(value) ||
      (spec.type === "integer"
        ? !Number.isSafeInteger(value) ||
          value < spec.minimum ||
          value > spec.maximum
        : typeof value !== spec.type) ||
      value === "" ||
      (spec.enum && !spec.enum.includes(value))
    )
      throw Error("Invalid arguments");
  }
  const entry = tables.find((t) => t.id === args.table);
  if (required.includes("table") && !entry)
    throw Error("Table absent from manifest");
  const target = entry && client.database(entry.databaseId).table(entry.id);
  const result = JSON.stringify(await tool.run(target, args));
  if (result.length > 250000)
    throw Error("Response too large. Request fewer rows or columns.");
  return result;
}
function send(id, data) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...data }) + "\n");
}
const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
for await (const line of createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
})) {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    send(null, { error: { code: -32700, message: "Parse error" } });
    continue;
  }
  if (!req || req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    send(null, { error: { code: -32600, message: "Invalid request" } });
    continue;
  }
  const { id, method, params } = req;
  if (id === undefined) continue;
  if (method === "initialize")
    send(id, {
      result: {
        protocolVersion: versions.includes(params?.protocolVersion)
          ? params.protocolVersion
          : versions[0],
        serverInfo: { name: "openDB", version: "2.0.0" },
        capabilities: { tools: {} },
      },
    });
  else if (method === "ping") send(id, { result: {} });
  else if (method === "tools/list")
    send(id, { result: { tools: tools.map(({ run, ...rest }) => rest) } });
  else if (method === "tools/call") {
    try {
      send(id, {
        result: { content: [{ type: "text", text: await invoke(params) }] },
      });
    } catch (error) {
      send(id, {
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: error.status
                ? "API request failed, HTTP " + error.status
                : "Check arguments, manifest, endpoint, and response size.",
            },
          ],
        },
      });
    }
  } else send(id, { error: { code: -32601, message: "Method not found" } });
}
