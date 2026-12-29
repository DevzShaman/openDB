const crypto = require("node:crypto");
const digest = (v) =>
  crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const fail = (ok, message, status = 400) => {
  if (!ok) throw Object.assign(new Error(message), { status });
};
const numeric = ["number", "integer", "decimal", "currency"];
const types = [
  "string",
  ...numeric,
  "email",
  "phone",
  "date",
  "datetime",
  "boolean",
  "enum",
  "array",
  "json",
  "relation",
  "file",
  "point",
];
const table = (kind) => kind === "tables" || /^d[0-9a-f]{15}$/.test(kind);
const validKey = (x) =>
  typeof x === "string" && /^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(x);
const ref = (c) => c.type === "relation" || c.type === "file";
function valid(c, v) {
  if (v === undefined || v === null) return c.required === false;
  switch (c.type) {
    case "number":
    case "decimal":
      return Number.isFinite(v);
    case "currency":
      return (
        Number.isFinite(v) &&
        Number.isSafeInteger(Math.round(v * 100)) &&
        Math.round(v * 100) / 100 === v
      );
    case "integer":
      return Number.isSafeInteger(v);
    case "boolean":
      return typeof v === "boolean";
    case "string":
      return typeof v === "string";
    case "enum":
      return c.options.includes(v);
    case "array":
      return Array.isArray(v);
    case "json":
      return typeof v === "object";
    case "point":
      return (
        Array.isArray(v) &&
        v.length === 2 &&
        v.every(Number.isFinite) &&
        Math.abs(v[0]) <= 90 &&
        Math.abs(v[1]) <= 180
      );
    case "email":
      return typeof v === "string" && /^\S+@\S+\.\S+$/.test(v);
    case "phone":
      return typeof v === "string" && /^\+?[0-9 ()-]{6,25}$/.test(v);
    case "date":
      return (
        typeof v === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(v) &&
        Number.isFinite(Date.parse(v)) &&
        new Date(v).toISOString().slice(0, 10) === v
      );
    case "datetime":
      return (
        typeof v === "string" &&
        /^\d{4}-\d{2}-\d{2}T/.test(v) &&
        Number.isFinite(Date.parse(v))
      );
    case "file":
    case "relation":
      return typeof v === "string" && /^[a-f0-9-]{36}$/.test(v);
  }
}
function schema(input) {
  fail(
    Array.isArray(input) && input.length > 0 && input.length <= 50,
    "Use 1-50 columns",
  );
  const names = new Set();
  const result = input.map((x) => {
    fail(
      validKey(x?.name) && !names.has(x.name) && types.includes(x.type),
      "Invalid or duplicate column name or type",
    );
    names.add(x.name);
    const c = { name: x.name, type: x.type, required: x.required !== false };
    if (x.type === "enum") {
      fail(
        Array.isArray(x.options) &&
          x.options.length &&
          x.options.every((v) => typeof v === "string" && v.length <= 100),
        "Enum requires a list of strings",
      );
      c.options = [...new Set(x.options)];
    }
    if (ref(c)) {
      fail(
        typeof x.target === "string" && /^[a-f0-9-]{36}$/.test(x.target),
        "Specify a target ID",
      );
      c.target = x.target;
    }
    if (Object.hasOwn(x, "default")) {
      fail(valid(c, x.default) && !ref(c), "Invalid default for " + c.name);
      c.default = x.default;
    }
    if (x.unique || x.indexed) {
      fail(
        !["json", "array", "point"].includes(c.type),
        "Index requires a scalar column",
      );
      c.indexed = true;
      if (x.unique) c.unique = true;
    }
    return c;
  });
  fail(Buffer.byteLength(JSON.stringify(result)) < 48000, "Schema too large");
  return result;
}
function validateRow(columns, b) {
  fail(
    Array.isArray(columns) &&
      b &&
      typeof b === "object" &&
      !Array.isArray(b) &&
      Object.keys(b).every((k) => columns.some((c) => c.name === k)),
    "Unknown column or invalid row",
  );
  const out = Object.fromEntries(
    columns.map((c) => {
      let val = Object.hasOwn(b, c.name) ? b[c.name] : c.default;
      fail(valid(c, val), "Invalid or missing " + c.name + " (" + c.type + ")");
      return [c.name, val ?? null];
    }),
  );
  fail(Buffer.byteLength(JSON.stringify(out)) <= 65536, "Row exceeds 64 KiB");
  return out;
}
async function list(r, sql, local) {
  const {
    field,
    op = "eq",
    value = "",
    sort,
    dir = "desc",
    q,
    limit = "100",
    offset = "0",
    select,
  } = r.query;
  const columns = r.meta.columns;
  const column = (k) => {
    const c = columns.find((x) => x.name === k);
    fail(c && validKey(c.name), "Unknown column");
    return c;
  };
  const expr = (c) => {
    // Only schema-validated identifiers enter JSON paths. Values are bound.
    let v = "JSON_EXTRACT(payload,'$." + c.name + "')";
    if (!local) v = "NULLIF(JSON_UNQUOTE(" + v + "),'null')";
    if (numeric.includes(c.type))
      v = "CAST(" + v + " AS " + (local ? "REAL" : "DECIMAL(65,20)") + ")";
    return v;
  };
  fail(
    /^\d{1,3}$/.test(limit) &&
      +limit >= 1 &&
      +limit <= 100 &&
      /^\d{1,10}$/.test(offset) &&
      ["asc", "desc"].includes(dir),
    "Invalid page or direction",
  );
  const args = [...r.scope];
  let where = r.where;
  if (q) {
    fail(typeof q === "string" && q.length <= 256, "Search term too long");
    where += " AND INSTR(LOWER(payload),LOWER(?))>0";
    args.push(q);
  }
  if (field) {
    const c = column(field),
      v = expr(c),
      ops = { eq: "=", ne: "<>", lt: "<", gt: ">", lte: "<=", gte: ">=" };
    fail(
      typeof value === "string" &&
        (Object.hasOwn(ops, op) || op === "contains"),
      "Invalid filter",
    );
    let typed = value;
    if (numeric.includes(c.type) && op !== "contains") {
      typed = Number(value);
      fail(Number.isFinite(typed), "Invalid number");
    }
    if (c.type === "boolean" && op !== "contains") {
      fail(["true", "false"].includes(value), "Use true or false");
      typed = value === "true";
    }
    if (c.indexed && op === "eq") {
      where +=
        " AND id IN (SELECT item_id FROM lb_lookup WHERE table_id=? AND column_name=? AND fingerprint=?)";
      args.push(r.params.k, c.name, digest(typed));
    } else {
      where +=
        " AND " +
        (op === "contains"
          ? "INSTR(LOWER(" + v + "),LOWER(?))>0"
          : v + " " + ops[op] + " ?");
      args.push(
        c.type === "boolean" && !local
          ? value
          : typeof typed === "boolean"
            ? Number(typed)
            : typed,
      );
    }
  }
  const order = sort ? expr(column(sort)) : "created";
  const keys = select
    ? String(select)
        .split(",")
        .map((k) => column(k).name)
    : null;
  const rows = await sql(
    "SELECT id,created,uid,label,payload,bytes FROM lb_items WHERE " +
      where +
      " ORDER BY " +
      order +
      " " +
      dir +
      ",id DESC LIMIT " +
      Number(limit) +
      " OFFSET " +
      Number(offset),
    ...args,
  );
  return rows.map(({ payload, ...x }) => {
    let data = JSON.parse(payload);
    if (keys) data = Object.fromEntries(keys.map((k) => [k, data[k]]));
    return { ...x, data };
  });
}
async function indexRow(tx, rid, columns, itemId, data) {
  for (const c of columns.filter((c) => c.indexed && data[c.name] != null)) {
    const fp = digest(data[c.name]);
    if (c.unique)
      fail(
        !(
          await tx(
            "SELECT item_id FROM lb_lookup WHERE table_id=? AND column_name=? AND fingerprint=? LIMIT 1",
            rid,
            c.name,
            fp,
          )
        ).length,
        "Duplicate value for " + c.name,
        409,
      );
    await tx(
      "INSERT INTO lb_lookup(table_id,column_name,fingerprint,item_id) VALUES(?,?,?,?)",
      rid,
      c.name,
      fp,
      itemId,
    );
  }
}
async function reindex(tx, rid, columns) {
  await tx("DELETE FROM lb_lookup WHERE table_id=?", rid);
  if (!columns.some((c) => c.indexed)) return;
  let after = "";
  for (;;) {
    const rows = await tx(
      "SELECT id,payload FROM lb_items WHERE rid=? AND id>? ORDER BY id LIMIT 100",
      rid,
      after,
    );
    for (const x of rows) {
      await indexRow(tx, rid, columns, x.id, JSON.parse(x.payload));
      after = x.id;
    }
    if (rows.length < 100) break;
  }
}
let lock = "";
async function targets(tx, pid, columns, data, uid) {
  for (const c of columns.filter(ref)) {
    const [x] = await tx(
      "SELECT kind FROM lb_resources WHERE pid=? AND id=?",
      pid,
      c.target,
    );
    fail(
      x && (c.type === "file" ? x.kind === "buckets" : table(x.kind)),
      "Invalid target for " + c.name,
    );
    if (data && data[c.name] != null) {
      const args = [c.target, data[c.name]];
      if (uid) args.push(uid);
      fail(
        (
          await tx(
            "SELECT id FROM lb_items WHERE rid=? AND id=?" +
              (uid ? " AND uid=?" : ""),
            ...args,
          )
        ).length,
        "Missing reference for " + c.name,
      );
    }
  }
}
async function locked(tx, p, k) {
  await tx("SELECT id FROM lb_projects WHERE id=?" + lock, p);
  const [x] = await tx(
    "SELECT kind,meta FROM lb_resources WHERE pid=? AND id=?" + lock,
    p,
    k,
  );
  fail(x && table(x.kind), "No such table", 404);
  return JSON.parse(x.meta);
}
async function insertOrUpdate(tx, r, columns, b, existing) {
  const { p, k } = r.params;
  const data = validateRow(columns, b),
    json = JSON.stringify(data),
    size = Buffer.byteLength(json);
  await targets(tx, p, columns, data, r.uid);
  const i = existing || crypto.randomUUID();
  if (existing) {
    await tx(
      "UPDATE lb_items SET payload=?,bytes=? WHERE " + r.where + " AND id=?",
      json,
      size,
      ...r.scope,
      i,
    );
    await tx("DELETE FROM lb_lookup WHERE item_id=?", i);
  } else
    await tx(
      "INSERT INTO lb_items VALUES(?,?,?,?,?,?,?,?)",
      i,
      Date.now(),
      k,
      r.uid || null,
      "",
      json,
      null,
      size,
    );
  await indexRow(tx, k, columns, i, data);
  return i;
}
async function write(r, s, transaction) {
  const { p, k, i } = r.params;
  let output = {};
  await transaction(async (tx) => {
    const { columns } = await locked(tx, p, k);
    if (r.method === "PATCH") {
      const [row] = await tx(
        "SELECT payload FROM lb_items WHERE " + r.where + " AND id=?" + lock,
        ...r.scope,
        i,
      );
      fail(row, "Row not found", 404);
      const { column, previous, value } = r.body;
      fail(
        columns.some((c) => c.name === column),
        "Column no longer exists",
        409,
      );
      const data = JSON.parse(row.payload);
      fail(
        JSON.stringify(data[column]) === JSON.stringify(previous),
        "This value changed. Reload before editing.",
        409,
      );
      output.id = await insertOrUpdate(
        tx,
        r,
        columns,
        { ...data, [column]: value },
        i,
      );
      return;
    }
    if (i)
      fail(
        (
          await tx(
            "SELECT id FROM lb_items WHERE " + r.where + " AND id=?" + lock,
            ...r.scope,
            i,
          )
        ).length,
        "No such row",
        404,
      );
    if (r.method === "DELETE") {
      await tx("DELETE FROM lb_row_trash WHERE expires<=?", Date.now());
      await tx(
        "INSERT INTO lb_row_trash(id,rid,uid,created,payload,expires) SELECT id,rid,uid,created,payload,? FROM lb_items WHERE " +
          r.where +
          " AND id=?",
        Date.now() + 2592000000,
        ...r.scope,
        i,
      );
      await tx(
        "DELETE FROM lb_items WHERE " + r.where + " AND id=?",
        ...r.scope,
        i,
      );
    } else output.id = await insertOrUpdate(tx, r, columns, r.body, i);
  });
  s.json(output);
}
async function batch(r, s, transaction) {
  fail(
    r.meta.columns &&
      Array.isArray(r.body) &&
      r.body.length > 0 &&
      r.body.length <= 100,
    "Batch requires 1-100 rows",
  );
  const ids = [];
  await transaction(async (tx) => {
    const { columns } = await locked(tx, r.params.p, r.params.k);
    for (const b of r.body) ids.push(await insertOrUpdate(tx, r, columns, b));
  });
  s.json({ ids });
}
async function install(app, { sql, local, transaction }) {
  lock = local ? "" : " FOR UPDATE";
  await sql(
    "CREATE TABLE IF NOT EXISTS lb_row_trash (id char(36) primary key,rid char(36),uid char(36),created bigint,payload longtext,expires bigint,foreign key(rid) references lb_resources(id) on delete cascade)" +
      (local
        ? ""
        : " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin"),
  );
  app.get("/admin/:p/schema/:k/trash", async (r, s) => {
    const rows = await sql(
      "SELECT t.id,t.payload FROM lb_row_trash t JOIN lb_resources r ON r.id=t.rid WHERE r.pid=? AND t.rid=? AND t.expires>? ORDER BY t.expires DESC LIMIT 100",
      r.params.p,
      r.params.k,
      Date.now(),
    );
    s.json(rows.map((x) => ({ id: x.id, data: JSON.parse(x.payload) })));
  });
  app.post("/admin/:p/schema/:k/trash/:i", async (r, s) => {
    const { p, k, i } = r.params;
    await transaction(async (tx) => {
      const { columns } = await locked(tx, p, k);
      const [row] = await tx(
        "SELECT * FROM lb_row_trash WHERE rid=? AND id=? AND expires>?" + lock,
        k,
        i,
        Date.now(),
      );
      fail(row, "No such deleted row", 404);
      const data = validateRow(columns, JSON.parse(row.payload));
      await targets(tx, p, columns, data);
      const payload = JSON.stringify(data);
      await tx(
        "INSERT INTO lb_items VALUES(?,?,?,?,?,?,?,?)",
        i,
        row.created,
        k,
        row.uid,
        "",
        payload,
        null,
        Buffer.byteLength(payload),
      );
      await indexRow(tx, k, columns, i, data);
      await tx("DELETE FROM lb_row_trash WHERE id=?", i);
    });
    s.json({ id: i });
  });
  await sql(
    "CREATE TABLE IF NOT EXISTS lb_lookup (table_id char(36),column_name varchar(50),fingerprint char(64),item_id char(36),primary key(table_id,column_name,fingerprint,item_id), foreign key(item_id) references lb_items(id) on delete cascade)" +
      (local
        ? ""
        : " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin"),
  );
  app.put("/admin/:p/schema/:k", async (r, s) => {
    const { p, k } = r.params;
    const columns = schema(r.body.columns);
    await transaction(async (tx) => {
      const meta = await locked(tx, p, k);
      fail(
        JSON.stringify(meta.columns) === JSON.stringify(r.body.original),
        "Schema changed. Reload this table.",
        409,
      );
      await targets(tx, p, columns);
      const [{ n }] = await tx(
        "SELECT COUNT(*) AS n FROM lb_items WHERE rid=?",
        k,
      );
      if (+n) {
        fail(
          meta.columns.every((c) => columns.some((x) => x.name === c.name)),
          "Columns can only be removed or renamed on empty tables",
        );
        fail(
          +n <= 1000,
          "Use an offline migration for tables above 1,000 rows",
        );
        let after = "";
        for (;;) {
          const rows = await tx(
            "SELECT id,payload FROM lb_items WHERE rid=? AND id>? ORDER BY id LIMIT 50",
            k,
            after,
          );
          for (const x of rows) {
            const data = validateRow(columns, JSON.parse(x.payload));
            await targets(tx, p, columns, data);
            const json = JSON.stringify(data);
            if (json !== x.payload)
              await tx(
                "UPDATE lb_items SET payload=?,bytes=? WHERE rid=? AND id=?",
                json,
                Buffer.byteLength(json),
                k,
                x.id,
              );
            after = x.id;
          }
          if (rows.length < 50) break;
        }
      }
      await reindex(tx, k, columns);
      await tx(
        "UPDATE lb_resources SET meta=? WHERE pid=? AND id=?",
        JSON.stringify({ ...meta, columns }),
        p,
        k,
      );
    });
    s.json({});
  });
}
module.exports = Object.assign(install, {
  schema,
  validateRow,
  list,
  reindex,
  write,
  batch,
  targets,
});
