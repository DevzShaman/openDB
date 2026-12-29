const test = require("node:test"),
  assert = require("node:assert/strict");
const password = require("crypto").randomBytes(18).toString("hex"),
  email = "owner@example.test";
Object.assign(process.env, {
  NODE_ENV: "test",
  LOCAL_SQLITE: "1",
  LOCAL_FILE: ":memory:",
  OWNER_EMAIL: email,
  OWNER_PASSWORD: password,
});
test("private console and project boundaries", async (t) => {
  const app = await require("./app")(),
    server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await require("events").once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  let cookie = "";
  async function call(
    path,
    data,
    status = 200,
    key,
    method = data ? "POST" : "GET",
  ) {
    const r = await fetch(origin + path, {
      method,
      headers: {
        "X-OpenDB": "test",
        "Content-Type": "application/json",
        ...(key ? { Authorization: "Bearer " + key } : { cookie }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const body = await r.text();
    assert.equal(r.status, status, path + " " + body.slice(0, 90));
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    return body.startsWith("{") || body.startsWith("[")
      ? JSON.parse(body)
      : body;
  }
  await call("/admin/projects", null, 401);
  await call("/login", { email, password });
  const p = (await call("/admin/projects", { name: "A" })).id,
    q = (await call("/admin/projects", { name: "B" })).id;
  const a = "/admin/" + p,
    b = "/v1/" + p;
  const table = (
    await call(a + "/tables", {
      name: "t",
      columns: [{ name: "title", type: "string" }],
      personal: true,
    })
  ).id;
  const url = b + "/tables/" + table + "/items";
  const key = (await call(a + "/keys", { name: "service", write: true })).key;
  const other = (
    await call("/admin/" + q + "/keys", { name: "other", write: true })
  ).key;
  const ro = (await call(a + "/keys", { name: "read" })).key;
  await call(url, null, 403, other);
  await call(url, { title: "x" }, 403, ro);
  await call(url, { title: 1 }, 400, key);
  await call(url, { title: "private" }, 200, key);
  await call(a + "/users", { name: email, password });
  const u = (await call(b + "/login", { email, password })).token;
  await call("/admin/projects", null, 401, u);
  assert.equal((await call(url, null, 200, u)).length, 0);
  const row = await call(url, { title: "mine" }, 200, u);
  await call(url + "/" + row.id, { title: "updated" }, 200, u, "PUT");
  assert.equal((await call(url, null, 200, ro)).length, 2);
  const legacy = await call(url, null, 200, ro);
  if (process.env.TEST_ARCHIVE) {
    const response = await fetch(origin + a + "/backup/upload?name=Restored", {
      method: "POST",
      headers: {
        cookie,
        "X-OpenDB": "test",
        "Content-Type": "application/octet-stream",
      },
      body: require("node:fs").readFileSync(process.env.TEST_ARCHIVE),
    });
    assert.equal(response.status, 200);
    const restored = (await call("/admin/projects")).projects.find(
      (x) => x.label === "Restored",
    );
    const root = "/admin/" + restored.id;
    for (const t of ["Products", "Orders"]) {
      const result = await call(root + "/sql/select", {
        query: "SELECT * FROM " + t,
      });
      assert.equal(result.rows.length, 1);
    }
    await call(root + "/branches/create", {
      source: "default",
      name: "Staging",
      schemaOnly: false,
    });
    const branch = (await call(root + "/resources")).find(
      (x) => x.label === "Staging",
    );
    assert.equal(
      (
        await call(root + "/sql/select", {
          databaseId: branch.id,
          query: "SELECT * FROM Products",
        })
      ).rows.length,
      1,
    );
    await call(root + "/sql/select", { query: "DELETE FROM Products" }, 400);
  }
  const ownerRow = a + "/tables/" + table + "/items/" + row.id;
  await call(
    ownerRow,
    { column: "title", previous: "stale", value: "wrong" },
    409,
    null,
    "PATCH",
  );
  await call(
    ownerRow,
    { column: "title", previous: "updated", value: "updated" },
    200,
    null,
    "PATCH",
  );
  const metrics = await call(a + "/metrics?hours=1");
  assert.ok(metrics.events.some((event) => event.status === 200));
  assert.ok(metrics.events.some((event) => event.status >= 400));
  await call(a + "/metrics?hours=2", null, 400);
  const db = (await call(a + "/databases", { name: "Shop" })).id;
  const second = (await call(a + "/databases", { name: "Warehouse" })).id;
  const data = {
    name: "t",
    databaseId: db,
    columns: [{ name: "sku", type: "string" }],
  };
  const tid = (await call(a + "/tables", data)).id;
  await call(a + "/tables", data, 409);
  await call(a + "/tables", { ...data, databaseId: second });
  await call("/admin/" + q + "/tables", data, 404);
  const scoped = b + "/databases/" + db + "/tables/" + tid + "/items";
  await call(scoped, { sku: "pen" }, 200, key);
  const select = (databaseId) =>
    call(a + "/sql/select", { databaseId, query: "SELECT sku FROM t" });
  assert.deepEqual((await select(db)).rows, [{ sku: "pen" }]);
  await call(a + "/sql/select", { databaseId: db, query: "DELETE FROM t" }, 400);
  await call("/admin/" + q + "/sql/select", { databaseId: db, query: "SELECT * FROM t" }, 404);
  for (const schemaOnly of [true, false]) {
    const name = schemaOnly ? "Schema" : "Snapshot";
    await call(a + "/branches/create", { source: db, name, schemaOnly });
    const branch = (await call(a + "/resources")).find((x) => x.label === name);
    assert.deepEqual((await select(branch.id)).rows, schemaOnly ? [] : [{ sku: "pen" }]);
    await call(a + "/resources/" + branch.id, null, 409, null, "DELETE");
  }
  await call(scoped, null, 403, other);
  await call(scoped.replace(db, second), null, 404, key);
  await call(a + "/resources/" + db, null, 409, null, "DELETE");
  await call(a + "/databases/" + db, { name: "Store" }, 200, null, "PUT");
  assert.equal((await call(scoped, null, 200, ro))[0].data.sku, "pen");
  assert.deepEqual(await call(url, null, 200, ro), legacy);
  assert.deepEqual(
    await call(
      url.replace("/tables/", "/databases/default/tables/"),
      null,
      200,
      ro,
    ),
    legacy,
  );
  const empty = (await call(a + "/databases", { name: "Empty" })).id;
  await call(a + "/resources/" + empty, null, 200, null, "DELETE");
  assert.equal(
    (await call(a + "/resources")).filter((x) => x.kind === "databases").length,
    5,
  );
  const bucket = (await call(a + "/buckets", { name: "docs" })).id;
  const files = b + "/buckets/" + bucket + "/items";
  const f = await call(files, { name: "test.txt", base64: "aGk=" }, 200, key);
  assert.equal(await call(files + "/" + f.id, null, 200, key), "hi");
  await call("/admin/projects/" + p, null, 200, null, "DELETE");
  await call(url, null, 404, key);
  if (process.env.UI_TEST) {
    const browser = await require("playwright-core").chromium.launch({
      channel: "msedge",
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    page.on("pageerror", (e) => console.log(e.message));
    await page.goto(origin);
    await page.fill("#email", email);
    await page.fill("#password", password);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Sign in");
    await click("New project");
    await page.fill("#name", "Web");
    await click("Create");
    await page.locator("#studio").waitFor();
    await page.locator("#period").selectOption("3");
    await click("Table editor");
    await page.locator("#filterTables").waitFor();
    await click("Databases");
    await click("Create database");
    await page.fill("#name", "Inventory");
    await click("Create");
    await click("Create table");
    await page.fill("#name", "Products");
    await click("Create");
    await click("Open");
    await click("Add row");
    await page.fill("[name=c0]", "Apple");
    await page.fill("[name=c1]", "3");
    await click("Save");
    await page.getByText("Apple").waitFor();
    await click("SQL editor");
    await page.locator("#sqlStudio").waitFor();
    await click("Schema designer");
    await page.getByRole("heading", { name: "Schema designer" }).waitFor();
    const grip = page.locator(".sd-grip").first();
    const initial = (await grip.boundingBox()).x;
    await grip.press("ArrowRight");
    const moved = (await grip.boundingBox()).x;
    assert.ok(moved > initial);
    await page.reload();
    await grip.waitFor();
    assert.equal((await grip.boundingBox()).x, moved);
    await click("Advisors");
    await page.getByText("Backup coverage").waitFor();
    await page.getByText(/No saved snapshots/).waitFor();
    await click("Branches");
    await page.locator("#branch-create").waitFor();
    await click("Table editor");
    await click("Edit table");
    await page.getByText("Apple").waitFor();
    await page.getByText("Apple", { exact: true }).dblclick();
    await page.locator(".sheetCell input").fill("Pear");
    await page.locator(".sheetCell input").press("Enter");
    await page.getByText("Pear", { exact: true }).waitFor();
    await page.getByText("Pear", { exact: true }).dblclick();
    await page.locator(".sheetCell input").fill("Apple");
    await page.locator(".sheetCell input").press("Enter");
    await page.getByText("Apple", { exact: true }).waitFor();
    await click("Observability");
    await page.getByText("Median latency").waitFor();
    await page.goBack();
    await page.getByText("Apple", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Apple").waitFor();
    await page
      .getByRole("button", { name: "Databases", exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: /Inventory/ }).click();
    await click("Open");
    await page.getByText("Apple").waitFor();
    await click("API keys");
    await click("Create API key");
    await page.fill("#name", "server");
    await click("Create");
    await click("Done");
    await click("Sign out");
    await page.locator("#email").waitFor();
  }
});
