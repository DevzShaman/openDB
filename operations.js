const crypto = require("crypto"),
  env = process.env;
module.exports = async function (
  app,
  {
    sql,
    one,
    check,
    id,
    session,
    issue,
    hash,
    token,
    password,
    email,
    limit,
    owner,
    suffix,
  },
) {
  const maxBytes =
    Math.min(10, Math.max(1, Number(env.UPLOAD_MB) || 2)) * 1048576;
  await sql(
    "CREATE TABLE IF NOT EXISTS lb_events (id char(36) primary key,pid char(36),created bigint,action varchar(240),status int,duration int)" +
      suffix,
  );
  await sql(
    "CREATE TABLE IF NOT EXISTS lb_options (pid char(36) primary key,config text,foreign key(pid) references lb_projects(id) on delete cascade)" +
      suffix,
  );
  const config = async (p) =>
    JSON.parse(
      (await one("SELECT config FROM lb_options WHERE pid=?", p))?.config ||
        "{}",
    );
  const mail =
    env.SMTP_URL && env.SMTP_FROM
      ? require("nodemailer").createTransport(env.SMTP_URL)
      : null;
  const send = (to, subject, text) =>
    mail
      ?.sendMail({ from: env.SMTP_FROM, to, subject, text })
      .catch(() => console.error("Mail delivery failed"));
  const publicUser = (meta) => {
    const {
      role = "member",
      blocked = false,
      profile = "",
      verified = false,
    } = JSON.parse(meta);
    return { role, blocked, profile, verified };
  };
  const hooks = (env.WEBHOOK_URLS || "")
    .split(",")
    .filter((x) => x.startsWith("https://"));
  const rates = new Map(),
    codes = new Map();
  const clean = () => {
    for (const map of [rates, codes])
      for (const [k, x] of map) if (x.until < Date.now()) map.delete(k);
    sql("DELETE FROM lb_events WHERE created<?", Date.now() - 2592000000).catch(
      () => {},
    );
  };
  setInterval(clean, 3600000).unref();
  app.use(async (r, s, next) => {
    const start = Date.now(),
      m = r.path.match(/^\/(v1|admin)\/([a-f0-9-]{36})(?:\/|$)/),
      p = m?.[2] || "";
    if (!m && r.path != "/login") return next();
    let cfg = {};
    s.once("finish", () => {
      const action =
        r.method + " " + r.path.replace(/[^a-z0-9_\/-]/gi, "").slice(0, 210);
      if (p || r.path === "/login")
        sql(
          "INSERT INTO lb_events VALUES(?,?,?,?,?,?)",
          id(),
          p,
          start,
          action,
          s.statusCode,
          Date.now() - start,
        ).catch(() => {});
      if (r.path === "/login" && env.LOGIN_ALERTS === "1")
        send(
          owner,
          "OpenDB sign-in",
          s.statusCode === 200 ? "Owner signed in" : "Failed sign-in",
        );
      if (
        cfg.hook &&
        hooks.includes(cfg.hook) &&
        env.WEBHOOK_SECRET &&
        s.statusCode < 300 &&
        ["POST", "PUT", "DELETE"].includes(r.method) &&
        r.path.includes("/items")
      ) {
        const body = JSON.stringify({ project: p, action, time: start });
        fetch(cfg.hook, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          headers: {
            "Content-Type": "application/json",
            "X-Lightbase-Signature": crypto
              .createHmac("sha256", env.WEBHOOK_SECRET)
              .update(body)
              .digest("hex"),
            "X-OpenDB-Signature": crypto
              .createHmac("sha256", env.WEBHOOK_SECRET)
              .update(body)
              .digest("hex"),
          },
          body,
        })
          .then((res) => res.body?.cancel())
          .catch(() => console.error("Webhook delivery failed"));
      }
    });
    if (m) {
      cfg = await config(p);
      r.config = cfg;
      if (m[1] === "v1") {
        const origin = r.get("Origin");
        if (origin && cfg.origins?.includes(origin)) {
          s.vary("Origin");
          s.set({
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Headers":
              "Content-Type,Authorization,X-OpenDB,X-Lightbase",
            "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
          });
          if (r.method === "OPTIONS") return s.sendStatus(204);
        }
        let rate = rates.get(p);
        if (!rate || rate.until < Date.now()) {
          rate = { count: 0, until: Date.now() + 60000 };
          rates.set(p, rate);
        }
        check(++rate.count <= (cfg.rpm || 600), "Project rate limit", 429);
      }
    }
    next();
  });
  const user = (p, label) =>
    one(
      "SELECT * FROM lb_resources WHERE pid=? AND kind='users' AND label=?",
      p,
      label,
    );
  const saveUser = async (u, meta) =>
    sql(
      "UPDATE lb_resources SET meta=? WHERE id=?",
      JSON.stringify(meta),
      u.id,
    );
  app.post("/v1/:p/register", limit, async (r, s) => {
    check(r.config?.signup, "Registration disabled", 403);
    const label = email(r.body.email),
      meta = { password: await password(r.body.password) };
    await sql(
      "INSERT INTO lb_resources VALUES(?,?,?,'users',?,?)",
      id(),
      Date.now(),
      r.params.p,
      label,
      JSON.stringify(meta),
    );
    s.json({ created: true });
  });
  app.post("/v1/:p/code", limit, async (r, s) => {
    check(mail && r.config?.otp, "Email codes disabled", 403);
    const label = email(r.body.email),
      u = await user(r.params.p, label);
    if (u && !publicUser(u.meta).blocked) {
      const code = String(crypto.randomInt(100000, 1000000));
      codes.set(u.id, { digest: hash(code), until: Date.now() + 300000 });
      send(
        label,
        "OpenDB sign-in code",
        "Your one-time code is " +
          code +
          ". It expires in five minutes. Never share this code.",
      );
    }
    s.json({ accepted: true });
  });
  app.post("/v1/:p/verify", limit, async (r, s) => {
    check(mail && r.config?.otp, "Email codes disabled", 403);
    const u = await user(r.params.p, email(r.body.email)),
      entry = codes.get(u?.id);
    check(
      entry &&
        entry.until > Date.now() &&
        entry.digest === hash(String(r.body.code)) &&
        !publicUser(u.meta).blocked,
      "Invalid code",
      401,
    );
    codes.delete(u.id);
    const meta = JSON.parse(u.meta);
    meta.verified = true;
    if (r.body.newPassword) {
      meta.password = await password(r.body.newPassword);
      await sql("DELETE FROM lb_sessions WHERE uid=?", u.id);
    }
    await saveUser(u, meta);
    s.json({ token: await issue(u.id) });
  });
  app.post("/v1/:p/google", limit, async (r, s) => {
    check(
      r.config?.google && env.GOOGLE_CLIENT_ID,
      "Google sign-in disabled",
      403,
    );
    const client = new (require("google-auth-library").OAuth2Client)();
    const ticket = await client
      .verifyIdToken({
        idToken: r.body.idToken,
        audience: env.GOOGLE_CLIENT_ID,
      })
      .catch(() => null);
    const payload = ticket?.getPayload();
    check(payload?.email_verified, "Invalid Google token", 401);
    const u = await user(r.params.p, email(payload.email));
    check(u && !publicUser(u.meta).blocked, "Account unavailable", 403);
    s.json({ token: await issue(u.id) });
  });
  app.get("/v1/:p/me", async (r, s) => {
    const u = await one(
      "SELECT r.id,r.label,r.meta FROM lb_resources r JOIN lb_sessions s ON s.uid=r.id WHERE r.pid=? AND s.digest=? AND s.expires>?",
      r.params.p,
      hash((r.get("Authorization") || "").replace(/^Bearer /, "")),
      Date.now(),
    );
    check(u && !publicUser(u.meta).blocked, "Unauthorized", 401);
    s.json({ id: u.id, email: u.label, ...publicUser(u.meta) });
  });
  const file = async (p, k, i) =>
    one(
      "SELECT i.*,r.meta FROM lb_items i JOIN lb_resources r ON r.id=i.rid WHERE r.pid=? AND r.kind='buckets' AND r.id=? AND i.id=?",
      p,
      k,
      i,
    );
  const sign = (path, expires) =>
    crypto
      .createHmac("sha256", env.SHARE_SECRET || env.OWNER_PASSWORD)
      .update(path + "|" + expires)
      .digest("hex");
  app.get("/files/:p/:k/:i", async (r, s) => {
    const { p, k, i } = r.params,
      f = await file(p, k, i);
    check(
      f &&
        (JSON.parse(f.meta).public ||
          (+r.query.expires > Date.now() &&
            r.query.sig === sign(r.path, r.query.expires))),
      "Link unavailable",
      403,
    );
    s.attachment(f.label)
      .type("application/octet-stream")
      .send(Buffer.from(f.content));
  });
  return {
    maxBytes,
    publicUser,
    ownerCheck(r) {
      if (env.OWNER_TOTP_SECRET) {
        const OTP = require("otpauth");
        check(
          new OTP.TOTP({
            secret: OTP.Secret.fromBase32(env.OWNER_TOTP_SECRET),
          }).validate({ token: String(r.body.code || ""), window: 1 }) !== null,
          "Authenticator code required",
          401,
        );
      }
    },
    async key(p, b) {
      const target = b.target || "",
        days = Number(b.days || 0);
      check(Number.isInteger(days) && days >= 0 && days <= 3650);
      if (target)
        check(
          typeof target === "string" &&
            (target === "default" ||
              (await one(
                "SELECT id FROM lb_resources WHERE pid=? AND id=? AND kind NOT IN ('keys','users')",
                p,
                target,
              ))),
          "Invalid scope",
        );
      return { target, expires: days ? Date.now() + days * 86400000 : 0 };
    },
    authorize(key, r, resource) {
      check(!key.expires || key.expires > Date.now(), "Expired key", 403);
      check(
        !key.target ||
          key.target === r.params.k ||
          key.target ===
            (resource.kind === "tables" ? "default" : resource.kind),
        "Outside key scope",
        403,
      );
      check(key.write || r.method === "GET", "Read only", 403);
    },
    async admin() {
      app.get("/admin/:p/metrics", async (r, s) => {
        const hours = Number(r.query.hours || 1);
        check([1, 24, 168].includes(hours));
        const until = Date.now(),
          since = until - hours * 3600000;
        const events = await sql(
          "SELECT created,action,status,duration FROM lb_events WHERE pid=? AND created>=? AND created<=? AND action LIKE '% /v1/%' ORDER BY created DESC LIMIT 5001",
          r.params.p,
          since,
          until,
        );
        s.json({
          until,
          since,
          truncated: events.length > 5000,
          events: events.slice(0, 5000),
        });
      });
      app.get("/admin/:p/operations", async (r, s) => {
        const p = r.params.p,
          now = Date.now();
        const events = await sql(
          "SELECT * FROM lb_events WHERE (pid=? OR pid='') ORDER BY created DESC LIMIT 60",
          p,
        );
        const sessions = await sql(
          "SELECT s.id,s.created,s.expires,r.label FROM lb_sessions s LEFT JOIN lb_resources r ON r.id=s.uid WHERE (s.uid IS NULL OR r.pid=?) AND s.expires>? ORDER BY s.created DESC LIMIT 100",
          p,
          now,
        );
        const series = await sql(
          "SELECT floor(created/86400000) AS day,count(*) AS hits,sum(CASE WHEN status>=400 THEN 1 ELSE 0 END) AS errors FROM lb_events WHERE pid=? AND created>=? AND action LIKE '% /v1/%' GROUP BY floor(created/86400000)",
          p,
          (Math.floor(now / 86400000) - 6) * 86400000,
        );
        s.json({
          events,
          sessions,
          series,
          config: r.config,
          otp: !!mail,
          google: !!env.GOOGLE_CLIENT_ID,
          totp: !!env.OWNER_TOTP_SECRET,
          hooks: env.WEBHOOK_SECRET
            ? hooks.map((x) => new URL(x).hostname)
            : [],
          maxBytes,
          selected: hooks.indexOf(r.config?.hook),
          ...{ config: { ...r.config, hook: undefined } },
        });
      });
      app.put("/admin/:p/operations", async (r, s) => {
        const p = r.params.p,
          b = r.body,
          origins = String(b.origins || "")
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
        check(
          origins.every((x) => {
            try {
              return new URL(x).origin === x && x.startsWith("https://");
            } catch {
              return false;
            }
          }),
          "Use HTTPS origins without paths",
        );
        const rpm = Number(b.rpm);
        check(Number.isInteger(rpm) && rpm > 0 && rpm <= 100000);
        const cfg = JSON.stringify({
          origins,
          rpm,
          signup: !!b.signup,
          google: !!b.google,
          otp: !!b.otp,
          hook: hooks[Number(b.hook)],
        });
        if (await one("SELECT pid FROM lb_options WHERE pid=?", p))
          await sql("UPDATE lb_options SET config=? WHERE pid=?", cfg, p);
        else await sql("INSERT INTO lb_options VALUES(?,?)", p, cfg);
        s.json({});
      });
      app.delete("/admin/:p/sessions/:sid", async (r, s) => {
        await sql(
          "DELETE FROM lb_sessions WHERE id=? AND (uid IS NULL OR uid IN (SELECT id FROM lb_resources WHERE pid=?))",
          r.params.sid,
          r.params.p,
        );
        s.json({});
      });
      app.put("/admin/:p/users/:uid", async (r, s) => {
        const u = await one(
          "SELECT * FROM lb_resources WHERE pid=? AND id=? AND kind='users'",
          r.params.p,
          r.params.uid,
        );
        check(u, "Unknown user", 404);
        const meta = JSON.parse(u.meta);
        meta.blocked = !!r.body.blocked;
        meta.profile = String(r.body.profile || "").slice(0, 500);
        meta.role = String(r.body.role || "member").slice(0, 50);
        if (r.body.password) meta.password = await password(r.body.password);
        await saveUser(u, meta);
        if (meta.blocked || r.body.password) {
          codes.delete(u.id);
          await sql("DELETE FROM lb_sessions WHERE uid=?", u.id);
        }
        s.json({});
      });
      app.put("/admin/:p/buckets/:k/visibility", async (r, s) => {
        await sql(
          "UPDATE lb_resources SET meta=? WHERE pid=? AND id=? AND kind='buckets'",
          JSON.stringify({ public: r.body.public === true }),
          r.params.p,
          r.params.k,
        );
        s.json({});
      });
      app.get("/admin/:p/buckets/:k/:i/:action", async (r, s, next) => {
        const { p, k, i, action } = r.params;
        if (!["preview", "share"].includes(action) || i === "items")
          return next();
        const f = await file(p, k, i);
        check(f, "File not found", 404);
        if (action === "preview") {
          const image = await require("sharp")(Buffer.from(f.content), {
            limitInputPixels: 20000000,
          })
            .resize(640, 480, { fit: "inside", withoutEnlargement: true })
            .webp()
            .toBuffer()
            .catch(() => null);
          check(image, "Image preview unavailable");
          return s.type("image/webp").send(image);
        }
        const path = "/files/" + p + "/" + k + "/" + i,
          expires = Date.now() + 3600000;
        s.json({
          url: JSON.parse(f.meta).public
            ? path
            : path + "?expires=" + expires + "&sig=" + sign(path, expires),
        });
      });
    },
  };
};
