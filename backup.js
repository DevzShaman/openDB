const { gzipSync, gunzipSync } = require("node:zlib");
const { randomBytes } = require("node:crypto");
const raw = require("express").raw({
  type: "application/octet-stream",
  limit: "16mb",
});
const day = 86400000,
  max = 16 * 1024 * 1024;
const maxFile =
  Math.min(10, Math.max(1, Number(process.env.UPLOAD_MB) || 2)) * 1048576;
const databaseId = () => "d" + randomBytes(8).toString("hex").slice(0, 15);
const named = (x) => /^d[0-9a-f]{15}$/.test(x);
const recipes = {
  "E-commerce": [
    "Products:title,price#,available?",
    "Categories:title",
    "Orders:customer,total#",
    "Customers:name,email",
    "Payments:reference,amount#",
  ],
  CRM: [
    "Leads:name,email",
    "Contacts:name,phone",
    "Followups:contact,due",
    "Deals:title,value#",
  ],
  "Real estate": [
    "Properties:address,price#",
    "Customers:name,email",
    "Bookings:property,date",
    "Payments:reference,amount#",
  ],
  Inventory: [
    "Products:sku,name",
    "Stock:sku,quantity#",
    "Suppliers:name,phone",
    "Purchases:sku,cost#",
  ],
  Accounting: [
    "Invoices:reference,total#",
    "Expenses:title,amount#",
    "Transactions:reference,amount#",
  ],
  Blog: [
    "Posts:title,body,published?",
    "Categories:title",
    "Authors:name,email",
    "Comments:author,message",
  ],
  Employees: [
    "Employees:name,email",
    "Attendance:employee,present?",
    "Salaries:employee,amount#",
  ],
};
module.exports = async function (
  app,
  { sql, one, check, id, local, transaction },
) {
  const prefix = "/admin/:p/backup";
  const suffix = local
    ? ""
    : " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin";
  const init = async () => {
    await sql(
      "CREATE TABLE IF NOT EXISTS lb_schedule (pid char(36) primary key,due bigint,keep_days int,problem varchar(120),foreign key(pid) references lb_projects(id) on delete cascade)" +
        suffix,
    );
    await sql(
      "CREATE TABLE IF NOT EXISTS lb_snapshots (id char(36) primary key,pid char(36),created bigint,sz int,archive longblob,foreign key(pid) references lb_projects(id) on delete cascade)" +
        suffix,
    );
  };
  let ready;
  const ensure = () =>
    ready ||
    (ready = init().catch((e) => {
      ready = null;
      throw e;
    }));
  const label = (x) => {
    check(
      typeof x === "string" && x.trim() && x.length <= 80,
      "Use a name up to 80 characters",
    );
    return x.trim();
  };
  function snapshot(pid, db, schemaOnly) {
    return transaction(async (sql) => {
      const one = async (...args) => (await sql(...args))[0];
      const project = await one(
        "SELECT label FROM lb_projects WHERE id=?",
        pid,
      );
      check(project, "Project not found", 404);
      let resources = await sql(
        "SELECT id,created,kind,label,meta FROM lb_resources WHERE pid=? AND kind NOT IN ('users','keys')",
        pid,
      );
      resources = resources.filter(
        (x) =>
          ["databases", "buckets", "tables"].includes(x.kind) || named(x.kind),
      );
      if (db) {
        check(
          db === "default" ||
            resources.some((x) => x.kind === "databases" && x.id === db),
          "Unknown database",
        );
        resources = resources.filter(
          (x) => x.id === db || x.kind === (db === "default" ? "tables" : db),
        );
      }
      const records = [],
        ids = new Set(resources.map((x) => x.id));
      for (const x of resources) {
        const meta = JSON.parse(x.meta);
        x.meta = meta.columns
          ? { columns: meta.columns, personal: !!meta.personal }
          : {};
        for (const col of meta.columns || [])
          if (col.target)
            check(
              ids.has(col.target),
              "This table links outside its database. Export the whole project.",
            );
      }
      if (!schemaOnly && resources.length) {
        const scope = db
          ? " AND r.kind=?"
          : " AND r.kind NOT IN ('users','keys','databases')";
        const args = db ? [pid, db === "default" ? "tables" : db] : [pid];
        const from =
          " FROM lb_items i JOIN lb_resources r ON i.rid=r.id WHERE r.pid=?" +
          scope;
        const size = await one(
          "SELECT sum(i.bytes) AS sz,count(*) AS n" + from,
          ...args,
        );
        check(
          Number(size.sz) <= max && size.n <= 25000,
          "Export one database at a time or use a MySQL backup",
          413,
        );
        const rows = await sql(
          "SELECT i.id,i.rid,i.created,i.label,i.payload,i.content" + from,
          ...args,
        );
        for (const x of rows)
          if (ids.has(x.rid))
            records.push({
              ...x,
              content:
                x.content == null
                  ? null
                  : Buffer.from(x.content).toString("base64"),
            });
      }
      check(
        resources.length <= 5000,
        "Archive exceeds 5,000 resources. Use a MySQL backup.",
        413,
      );
      const archive = {
        version: 2,
        name: project.label,
        created: Date.now(),
        resources,
        records,
      };
      check(
        Buffer.byteLength(JSON.stringify(archive)) <= max,
        "Archive exceeds 16 MiB. Use a MySQL backup.",
        413,
      );
      return archive;
    });
  }
  function parse(buffer) {
    check(Buffer.isBuffer(buffer), "Choose a Lightbase archive");
    try {
      return JSON.parse(buffer.toString("utf8"));
    } catch {
      check(false, "Invalid JSON archive");
    }
  }
  function validate(a) {
    check(
      a &&
        a.version === 2 &&
        Array.isArray(a.resources) &&
        Array.isArray(a.records) &&
        a.resources.length <= 5000 &&
        a.records.length <= 25000,
      "Invalid backup format",
    );
    const resourceIds = new Set(a.resources.map((x) => x?.id));
    const byId = new Map(),
      remap = new Map();
    for (const x of [...a.resources, ...a.records]) {
      check(
        x &&
          typeof x.id === "string" &&
          (/^[0-9a-f-]{36}$/.test(x.id) || named(x.id)) &&
          !byId.has(x.id) &&
          Number.isSafeInteger(x.created),
        "Invalid or duplicate archive ID",
      );
      byId.set(x.id, x);
      remap.set(x.id, named(x.id) ? databaseId() : id());
    }
    const schemas = new Map();
    for (const x of a.resources) {
      label(x.label);
      check((x.kind === "databases") === named(x.id), "Invalid database ID");
      check(
        ["databases", "buckets", "tables"].includes(x.kind) ||
          (named(x.kind) &&
            resourceIds.has(x.kind) &&
            byId.get(x.kind)?.kind === "databases"),
        "Invalid resource type",
      );
      if (x.kind === "databases" || x.kind === "buckets") {
        schemas.set(x.id, {});
        continue;
      }
      const columns = x.meta?.columns;
      check(
        Array.isArray(columns) &&
          columns.length > 0 &&
          columns.length <= 50 &&
          columns.every(
            (c) =>
              c &&
              typeof c.name === "string" &&
              /^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(c.name) &&
              typeof c.type === "string" &&
              /^[a-zA-Z]+$/.test(c.type),
          ),
        "Invalid table schema",
      );
      const schema = require("./database").schema;
      const clean = schema(columns);
      schemas.set(x.id, {
        personal: x.meta.personal === true,
        columns: clean.map((c) => {
          if (!c.target) return c;
          const t = byId.get(c.target);
          check(
            t &&
              resourceIds.has(c.target) &&
              (c.type === "file"
                ? t.kind === "buckets"
                : t.kind === "tables" || named(t.kind)),
            "Missing relation target",
          );
          return { ...c, target: remap.get(c.target) };
        }),
      });
    }
    const items = a.records.map((x) => {
      const parent = schemas.get(x.rid);
      check(
        parent && !named(x.rid) && !named(x.id),
        "Invalid record reference",
      );
      if (!parent.columns) {
        label(x.label);
        check(
          typeof x.content === "string" &&
            x.content.length <= Math.ceil(maxFile / 3) * 4,
          "Invalid file",
        );
        const file = Buffer.from(x.content, "base64");
        check(
          file.length <= maxFile && file.toString("base64") === x.content,
          "Malformed file",
        );
        let metadata;
        try {
          metadata = JSON.parse(x.payload ?? "null");
        } catch {
          check(false, "Invalid file metadata");
        }
        return [
          remap.get(x.id),
          x.created,
          remap.get(x.rid),
          null,
          x.label,
          metadata?.folder
            ? JSON.stringify({ folder: label(metadata.folder) })
            : "null",
          file,
          file.length,
        ];
      }
      let obj;
      try {
        obj = JSON.parse(x.payload);
      } catch {}
      check(
        obj && typeof obj === "object" && !Array.isArray(obj),
        "Malformed row",
      );
      for (const c of parent.columns)
        if (["relation", "file"].includes(c.type) && obj[c.name] != null) {
          check(
            remap.has(obj[c.name]) &&
              remap.get(byId.get(obj[c.name]).rid) === c.target,
            "Missing linked row or file",
          );
          obj[c.name] = remap.get(obj[c.name]);
        }
      const data = JSON.stringify(
        require("./database").validateRow(parent.columns, obj),
      );
      check(Buffer.byteLength(data) <= 65536, "Oversized row");
      return [
        remap.get(x.id),
        x.created,
        remap.get(x.rid),
        null,
        "",
        data,
        null,
        Buffer.byteLength(data),
      ];
    });
    return { items, schemas, remap };
  }
  async function restore(a, title, branch) {
    const { items, schemas, remap } = validate(a);
    const pid = branch?.pid || id();
    const target = branch ? databaseId() : null;
    return transaction(async (sql) => {
      if (branch) {
        await sql(
          "INSERT INTO lb_resources VALUES(?,?,?,?,?,?)",
          target,
          Date.now(),
          pid,
          "databases",
          label(title),
          JSON.stringify({
            branchOf: branch.source,
            schemaOnly: branch.schemaOnly,
          }),
        );
      } else
        await sql(
          "INSERT INTO lb_projects VALUES(?,?,?)",
          pid,
          Date.now(),
          label(title),
        );
      for (const x of a.resources) {
        if (branch && x.kind === "databases") continue;
        await sql(
          "INSERT INTO lb_resources VALUES(?,?,?,?,?,?)",
          remap.get(x.id),
          x.created,
          pid,
          target || remap.get(x.kind) || x.kind,
          x.label,
          JSON.stringify(schemas.get(x.id)),
        );
      }
      for (const row of items)
        await sql("INSERT INTO lb_items VALUES(?,?,?,?,?,?,?,?)", ...row);
      for (const [old, meta] of schemas)
        if (meta.columns?.some((c) => c.indexed || c.unique))
          await require("./database").reindex(
            sql,
            remap.get(old),
            meta.columns,
          );
      return { id: target || pid };
    });
  }
  app.post("/admin/:p/branches/create", async (r, s) => {
    const { source, name, schemaOnly = true } = r.body || {};
    check(
      typeof source === "string" && (source === "default" || named(source)),
      "Choose a source database",
    );
    check(typeof schemaOnly === "boolean", "Invalid copy mode");
    const title = label(name);
    check(title.toLowerCase() !== "default", "Default is reserved");
    const pid = r.params.p;
    const archive = await snapshot(pid, source, schemaOnly);
    s.json(await restore(archive, title, { pid, source, schemaOnly }));
  });
  async function save(pid, keep) {
    const data = gzipSync(JSON.stringify(await snapshot(pid)));
    await sql(
      "INSERT INTO lb_snapshots VALUES(?,?,?,?,?)",
      id(),
      pid,
      Date.now(),
      data.length,
      data,
    );
    if (keep)
      await sql(
        "DELETE FROM lb_snapshots WHERE pid=? AND created<?",
        pid,
        Date.now() - keep * day,
      );
  }
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    try {
      await ensure();
      for (const x of await sql(
        "SELECT * FROM lb_schedule WHERE due<=?",
        Date.now(),
      )) {
        try {
          await save(x.pid, x.keep_days);
          await sql(
            "UPDATE lb_schedule SET due=?,problem=NULL WHERE pid=?",
            Date.now() + day,
            x.pid,
          );
        } catch {
          await sql(
            "UPDATE lb_schedule SET due=?,problem=? WHERE pid=?",
            Date.now() + 3600000,
            "Snapshot failed. Check size, disk and database limits.",
            x.pid,
          );
        }
      }
    } catch {
      console.error("Backup scheduler unavailable");
    } finally {
      busy = false;
    }
  }
  if (!local) {
    setTimeout(run, 15000).unref();
    setInterval(run, 900000).unref();
  }
  app.get(prefix + "/export", async (r, s) =>
    s
      .attachment("lightbase-" + Date.now() + ".json")
      .json(await snapshot(r.params.p, r.query.db, r.query.schema === "1")),
  );
  app.post(prefix + "/upload", raw, async (r, s) => {
    const a = parse(r.body);
    if (r.query.preview === "1") {
      validate(a);
      return s.json({
        resources: a.resources.length,
        records: a.records.length,
      });
    }
    s.json(await restore(a, r.query.name));
  });
  app.post(prefix + "/clone", async (r, s) => {
    const recipe = r.body.template;
    let a;
    if (recipe) {
      check(Object.hasOwn(recipes, recipe), "Unknown template");
      a = {
        version: 2,
        records: [],
        resources: recipes[recipe].map((line) => {
          const [title, fields] = line.split(":");
          return {
            id: id(),
            created: Date.now(),
            label: title,
            kind: "tables",
            meta: {
              columns: fields.split(",").map((f) => ({
                name: f.replace(/[?#]/g, ""),
                type: f.endsWith("?")
                  ? "boolean"
                  : f.endsWith("#")
                    ? "number"
                    : "string",
              })),
            },
          };
        }),
      };
    } else a = await snapshot(r.params.p, null, r.body.schema === true);
    s.json(await restore(a, r.body.name));
  });
  app.get(prefix + "/list", async (r, s) => {
    await ensure();
    s.json({
      templates: Object.keys(recipes),
      schedule: await one("SELECT * FROM lb_schedule WHERE pid=?", r.params.p),
      snapshots: await sql(
        "SELECT id,created,sz FROM lb_snapshots WHERE pid=? ORDER BY created DESC",
        r.params.p,
      ),
    });
  });
  app.post(prefix + "/schedule", async (r, s) => {
    await ensure();
    const keep = Number(r.body.days);
    check([0, 7, 14, 30].includes(keep), "Invalid retention");
    if (!keep) await sql("DELETE FROM lb_schedule WHERE pid=?", r.params.p);
    else
      await sql(
        "REPLACE INTO lb_schedule(pid,due,keep_days) VALUES(?,?,?)",
        r.params.p,
        Date.now(),
        keep,
      );
    await run();
    s.json({});
  });
  app.post(prefix + "/save", async (r, s) => {
    await ensure();
    await save(r.params.p);
    s.json({});
  });
  app.get(prefix + "/saved/:id", async (r, s) => {
    await ensure();
    const row = await one(
      "SELECT archive FROM lb_snapshots WHERE pid=? AND id=?",
      r.params.p,
      r.params.id,
    );
    check(row, "Snapshot not found", 404);
    s.attachment("lightbase-" + r.params.id + ".json")
      .type("application/json")
      .send(gunzipSync(row.archive, { maxOutputLength: max }));
  });
};
