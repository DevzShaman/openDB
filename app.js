const express = require("express"),
  crypto = require("node:crypto"),
  bcrypt = require("bcryptjs"),
  env = process.env;
const app = express(),
  local = env.LOCAL_SQLITE === "1" && env.NODE_ENV !== "production";
const id = () => crypto.randomUUID(),
  token = () => crypto.randomBytes(32).toString("hex"),
  hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
function check(ok, message = "Invalid input", status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
const name = (s) => {
  check(
    typeof s === "string" && s.trim() && s.length <= 80,
    "Enter a name up to 80 characters",
  );
  return s.trim();
};
const email = (s) => {
  s = name(s).toLowerCase();
  check(/^\S+@\S+\.\S+$/.test(s), "Invalid email");
  return s;
};
async function password(s) {
  check(
    typeof s === "string" && s.length >= 14 && Buffer.byteLength(s) <= 72,
    "Use at least 14 characters and at most 72 bytes",
  );
  return bcrypt.hash(s, 12);
}
let sql, transaction;
const dbTools = require("./database");
async function init() {
  check(
    env.OWNER_EMAIL && env.OWNER_PASSWORD,
    "Set OWNER_EMAIL and OWNER_PASSWORD",
  );
  const owner = email(env.OWNER_EMAIL),
    secret = await password(env.OWNER_PASSWORD);
  if (local) {
    const db = new (require("node:sqlite").DatabaseSync)(
      env.LOCAL_FILE || "local.sqlite",
    );
    const tx = async (q, ...a) => db.prepare(q).all(...a);
    let queue = Promise.resolve();
    function run(fn) {
      let task = queue.then(fn);
      queue = task.catch(() => {});
      return task;
    }
    sql = (...args) => run(() => tx(...args));
    transaction = (fn) =>
      run(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(tx);
          db.exec("COMMIT");
          return result;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      });
  } else {
    if (env.DATABASE_URL && !env.DB_PASSWORD) {
      let uri;
      try {
        uri = new URL(env.DATABASE_URL);
        if (uri.protocol !== "mysql:") throw new Error();
        env.DB_HOST = uri.hostname;
        env.DB_PORT = uri.port || "3306";
        env.DB_NAME = decodeURIComponent(uri.pathname.slice(1));
        env.DB_USER = decodeURIComponent(uri.username);
        env.DB_PASSWORD = decodeURIComponent(uri.password);
      } catch {
        throw new Error("Invalid MySQL DATABASE_URL");
      }
    }
    for (const k of ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"])
      check(env[k], "Missing " + k);
    const pool = require("mysql2/promise").createPool({
      host: env.DB_HOST,
      port: Number(env.DB_PORT || 3306),
      database: env.DB_NAME,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      connectionLimit: 4,
      charset: "utf8mb4",
    });
    sql = async (q, ...a) => (await pool.execute(q, a))[0];
    transaction = async (fn) => {
      const c = await pool.getConnection();
      try {
        await c.beginTransaction();
        const result = await fn(async (q, ...a) => (await c.execute(q, a))[0]);
        await c.commit();
        return result;
      } catch (e) {
        await c.rollback();
        throw e;
      } finally {
        c.release();
      }
    };
  }
  const suffix = local
    ? ""
    : " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin";
  for (const [table, cols] of Object.entries({
    projects: "label varchar(80)",
    resources:
      "pid char(36),kind varchar(16),label varchar(80),meta text,unique(pid,kind,label),foreign key(pid) references lb_projects(id) on delete cascade",
    items:
      "rid char(36),uid varchar(36),label varchar(100),payload longtext,content longblob,bytes int,foreign key(rid) references lb_resources(id) on delete cascade",
    sessions:
      "digest char(64) unique,uid char(36),expires bigint,foreign key(uid) references lb_resources(id) on delete cascade",
  }))
    await sql(
      "CREATE TABLE IF NOT EXISTS lb_" +
        table +
        " (id char(36) primary key,created bigint," +
        cols +
        ")" +
        suffix,
    );
  const one = async (...args) => (await sql(...args))[0];
  // Legacy resources keep their original kind, primary keys and row references.
  // A named database has a 16-character ID that fits the existing unique
  // (pid, kind, label) index, so table names are unique within each database.
  const named = (value) => /^d[0-9a-f]{15}$/.test(value);
  const scope = (value) => (value === "default" ? "tables" : value);
  app.use(
    require("helmet")({
      strictTransportSecurity: local ? false : undefined,
      contentSecurityPolicy: {
        directives: { "upgrade-insecure-requests": local ? null : [] },
      },
    }),
  );
  app.get("/inter.woff2", (r, s) =>
    s.sendFile(
      require.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
    ),
  );
  app.use("/font", express.static("node_modules/lucide-static/font"));
  app.use(express.static("public"));
  app.use((r, s, next) => {
    s.set("Cache-Control", "no-store");
    if (
      r.method !== "GET" &&
      r.method !== "OPTIONS" &&
      !r.get("X-OpenDB") &&
      !r.get("X-Lightbase")
    )
      return s.sendStatus(403);
    next();
  });
  app.use(express.json({ limit: "15mb" }));
  const limit = require("express-rate-limit").rateLimit({
    windowMs: 60000,
    limit: 12,
    keyGenerator: () => "shared",
    message: { error: "Too many attempts. Wait one minute." },
  });
  const cookie = local ? "lb" : "__Host-lb",
    opts = { httpOnly: true, secure: !local, sameSite: "strict", path: "/" };
  const session = (r) =>
    hash(
      owner +
        env.OWNER_PASSWORD +
        (r.headers.cookie || "")
          .split(/; */)
          .find((x) => x.startsWith(cookie + "="))
          ?.slice(cookie.length + 1) || "",
    );
  async function issue(uid) {
    const key = token();
    await sql("DELETE FROM lb_sessions WHERE expires<=?", Date.now());
    await sql(
      "INSERT INTO lb_sessions VALUES(?,?,?,?,?)",
      id(),
      Date.now(),
      hash(uid ? key : owner + env.OWNER_PASSWORD + key),
      uid,
      Date.now() + 43200000,
    );
    return key;
  }
  const context = {
    sql,
    one,
    check,
    id,
    local,
    transaction,
    session,
    issue,
    hash,
    token,
    password,
    email,
    limit,
    owner,
    suffix,
  };
  const ops = await require("./operations")(app, context);
  app.post("/login", limit, async (r, s) => {
    check(
      r.body?.email?.toLowerCase() === owner &&
        typeof r.body.password === "string" &&
        Buffer.byteLength(r.body.password) <= 72 &&
        (await bcrypt.compare(r.body.password, secret)),
      "Invalid credentials",
      401,
    );
    await ops.ownerCheck(r);
    s.cookie(cookie, await issue(null), opts).json({ owner });
  });
  app.use("/admin", async (r, s, next) => {
    check(
      await one(
        "SELECT id FROM lb_sessions WHERE digest=? AND expires>? AND uid IS NULL",
        session(r),
        Date.now(),
      ),
      "Sign in required",
      401,
    );
    next();
  });
  await ops.admin();
  await require("./sqlstudio")(app, context);
  await dbTools(app, context);
  await require("./backup")(app, context);
  app.post("/admin/logout", async (r, s) => {
    await sql("DELETE FROM lb_sessions WHERE digest=?", session(r));
    s.clearCookie(cookie, opts).json({});
  });
  app.get("/admin/projects", async (r, s) =>
    s.json({
      owner,
      projects: await sql("SELECT * FROM lb_projects ORDER BY created DESC"),
    }),
  );
  app.post("/admin/projects", async (r, s) => {
    const p = id();
    await sql(
      "INSERT INTO lb_projects VALUES(?,?,?)",
      p,
      Date.now(),
      name(r.body.name),
    );
    s.json({ id: p });
  });
  app.delete("/admin/projects/:p", async (r, s) => {
    await sql("DELETE FROM lb_projects WHERE id=?", r.params.p);
    s.json({});
  });
  app.get("/admin/:p/resources", async (r, s) => {
    const rows = await sql(
      "SELECT r.*, (SELECT count(*) FROM lb_items i WHERE i.rid=r.id) AS total,(SELECT sum(bytes) FROM lb_items i WHERE i.rid=r.id) AS size FROM lb_resources r WHERE pid=? ORDER BY created DESC",
      r.params.p,
    );
    s.json([
      { id: "default", pid: r.params.p, kind: "databases", label: "Default" },
      ...rows.map(({ meta, ...x }) => ({
        ...x,
        ...(named(x.kind)
          ? { kind: "tables", databaseId: x.kind }
          : x.kind === "tables"
            ? { databaseId: "default" }
            : {}),
        ...(x.kind === "users" ? ops.publicUser(meta) : JSON.parse(meta)),
        digest: undefined,
      })),
    ]);
  });
  app.put("/admin/:p/databases/:db", async (r, s) => {
    check(named(r.params.db), "Default cannot be renamed");
    const label = name(r.body.name);
    check(label.toLowerCase() !== "default", "Default is reserved");
    await sql(
      "UPDATE lb_resources SET label=? WHERE pid=? AND kind='databases' AND id=?",
      label,
      r.params.p,
      r.params.db,
    );
    s.json({});
  });
  app.post("/admin/:p/:kind", async (r, s) => {
    const { p, kind } = r.params,
      b = r.body,
      k = kind === "databases" ? "d" + token().slice(0, 15) : id();
    let label = name(b.name),
      meta = {},
      key;
    if (kind === "databases") {
      check(label.toLowerCase() !== "default", "Default is reserved");
    } else if (kind === "keys") {
      key = "lb_" + token();
      meta = {
        digest: hash(key),
        write: b.write === true,
        ...(await ops.key(p, b)),
      };
    } else if (kind === "users") {
      label = email(label);
      meta = { password: await password(b.password) };
    } else if (kind === "tables") {
      meta = {
        columns: dbTools.schema(b.columns),
        personal: b.personal === true,
      };
      await dbTools.targets(sql, p, meta.columns);
    } else check(kind === "buckets");
    if (
      kind === "tables" &&
      b.databaseId !== undefined &&
      b.databaseId !== "default"
    ) {
      check(
        typeof b.databaseId === "string" && named(b.databaseId),
        "Invalid database",
      );
      await sql(
        "INSERT INTO lb_resources (id,created,pid,kind,label,meta) SELECT ?,?,pid,id,?,? FROM lb_resources WHERE pid=? AND kind='databases' AND id=?",
        k,
        Date.now(),
        label,
        JSON.stringify(meta),
        p,
        b.databaseId,
      );
      check(
        await one("SELECT id FROM lb_resources WHERE id=?", k),
        "Database not found",
        404,
      );
      return s.json({ id: k });
    }
    await sql(
      "INSERT INTO lb_resources VALUES(?,?,?,?,?,?)",
      k,
      Date.now(),
      p,
      kind,
      label,
      JSON.stringify(meta),
    );
    s.json({ id: k, key });
  });
  app.delete("/admin/:p/resources/:k", async (r, s) => {
    const { p, k } = r.params;
    check(k !== "default", "Default cannot be deleted");
    if (named(k)) {
      await sql(
        local
          ? "DELETE FROM lb_resources WHERE pid=? AND id=? AND kind='databases' AND NOT EXISTS (SELECT 1 FROM lb_resources child WHERE child.pid=? AND child.kind=?)"
          : "DELETE d FROM lb_resources d LEFT JOIN lb_resources child ON child.pid=d.pid AND child.kind=d.id WHERE d.pid=? AND d.id=? AND d.kind='databases' AND child.id IS NULL",
        p,
        k,
        ...(local ? [p, k] : []),
      );
      check(
        !(await one("SELECT id FROM lb_resources WHERE pid=? AND id=?", p, k)),
        "Only empty databases can be deleted",
        409,
      );
      return s.json({});
    }
    await sql(
      "DELETE FROM lb_resources WHERE pid=? AND id=? AND kind<>'databases'",
      r.params.p,
      r.params.k,
    );
    s.json({});
  });
  app.post("/v1/:p/login", limit, async (r, s) => {
    const u = await one(
      "SELECT * FROM lb_resources WHERE pid=? AND kind='users' AND label=?",
      r.params.p,
      email(r.body.email),
    );
    check(
      u &&
        !JSON.parse(u.meta).blocked &&
        typeof r.body.password === "string" &&
        Buffer.byteLength(r.body.password) <= 72 &&
        (await bcrypt.compare(r.body.password, JSON.parse(u.meta).password)),
      "Invalid credentials",
      401,
    );
    s.json({ token: await issue(u.id) });
  });
  const base = "/:api/:p{/:segment/:db}/:kind/:k/items";
  app.use(base, async (r, s, next) => {
    const { api, p, kind, k } = r.params;
    check(
      ["admin", "v1"].includes(api) && ["tables", "buckets"].includes(kind),
      "Not found",
      404,
    );
    const resource = await one(
      "SELECT kind,meta FROM lb_resources WHERE pid=? AND id=?",
      p,
      k,
    );
    check(
      resource &&
        (resource.kind === kind || (kind === "tables" && named(resource.kind))),
      "Not found",
      404,
    );
    if (r.params.db)
      check(
        r.params.segment === "databases" &&
          kind === "tables" &&
          resource.kind === scope(r.params.db) &&
          r.params.db !== "tables",
        "Table not found in database",
        404,
      );
    r.meta = JSON.parse(resource.meta);
    r.scope = [k];
    r.where = "rid=?";
    if (api === "v1") {
      const digest = hash(
        (r.get("Authorization") || "").replace(/^Bearer /, ""),
      );
      const key = (
        await sql(
          "SELECT meta FROM lb_resources WHERE pid=? AND kind='keys'",
          p,
        )
      )
        .map((x) => JSON.parse(x.meta))
        .find((x) => x.digest === digest);
      if (key) ops.authorize(key, r, resource);
      else {
        const u = await one(
          "SELECT uid,r.meta FROM lb_sessions s JOIN lb_resources r ON r.id=s.uid WHERE r.pid=? AND s.digest=? AND s.expires>?",
          p,
          digest,
          Date.now(),
        );
        check(
          u && !JSON.parse(u.meta).blocked && r.meta.personal,
          "Forbidden",
          403,
        );
        r.where += " AND uid=?";
        r.scope.push(u.uid);
        r.uid = u.uid;
      }
    }
    next();
  });
  const fields = "id,created,uid,label,payload,bytes";
  const unpack = ({ payload, ...x }) => ({ ...x, data: JSON.parse(payload) });
  app.get(base, async (r, s) => {
    if (r.meta.columns) return s.json(await dbTools.list(r, sql, local));
    const offset = Number(r.query.offset || 0);
    check(Number.isSafeInteger(offset) && offset >= 0);
    s.json(
      (
        await sql(
          "SELECT " +
            fields +
            " FROM lb_items WHERE " +
            r.where +
            " ORDER BY created DESC,id DESC LIMIT 100 OFFSET " +
            offset,
          ...r.scope,
        )
      ).map(unpack),
    );
  });
  app.get(base + "/:i", async (r, s) => {
    const x = await one(
      "SELECT * FROM lb_items WHERE " + r.where + " AND id=?",
      ...r.scope,
      r.params.i,
    );
    check(x, "Not found", 404);
    if (x.content)
      s.attachment(x.label)
        .type("application/octet-stream")
        .send(Buffer.from(x.content));
    else s.json(unpack(x));
  });
  app.post(base + "/batch", async (r, s) => {
    check(r.meta.columns);
    return dbTools.batch(r, s, transaction);
  });
  app.post(base, async (r, s) => {
    if (r.meta.columns) return dbTools.write(r, s, transaction);
    const i = id(),
      label = name(r.body.name),
      content = Buffer.from(r.body.base64, "base64"),
      data = JSON.stringify({ folder: name(r.body.folder || "Root") });
    check(content.length <= ops.maxBytes, "File exceeds upload limit");
    await sql(
      "INSERT INTO lb_items VALUES(?,?,?,?,?,?,?,?)",
      i,
      Date.now(),
      r.params.k,
      r.uid || null,
      label,
      data,
      content,
      content?.length ?? Buffer.byteLength(data),
    );
    s.json({ id: i });
  });
  app.patch(base + "/:i", async (r, s) => {
    check(r.params.api === "admin" && r.meta.columns, "Console only", 403);
    return dbTools.write(r, s, transaction);
  });
  app.put(base + "/:i", async (r, s) => {
    check(r.meta.columns);
    return dbTools.write(r, s, transaction);
  });
  app.delete(base + "/:i", async (r, s) => {
    if (r.meta.columns) return dbTools.write(r, s, transaction);
    await sql(
      "DELETE FROM lb_items WHERE " + r.where + " AND id=?",
      ...r.scope,
      r.params.i,
    );
    s.json({});
  });
  app.use((err, r, s, next) => {
    const conflict = err.code === "ER_DUP_ENTRY" || err.errcode === 2067;
    if (!conflict && !err.status) console.error(err.code || err.name);
    s.status(conflict ? 409 : err.status || 500).json({
      error: conflict
        ? "Name already exists"
        : err.type
          ? "Invalid request body"
          : err.status
            ? err.message
            : "Request failed",
    });
  });
  return app;
}
module.exports = init;
