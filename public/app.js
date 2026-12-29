const $ = (q) => document.querySelector(q),
  root = $("#root"),
  modal = $("dialog"),
  out = $("output");
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const icon = (x) => '<i aria-hidden="true" class="icon-' + x + '"></i>',
  brand =
    '<div class="brand"><span class="mark"><img src="/opendb.png" alt=""></span><span>Open<strong>DB</strong></span></div>',
  art =
    '<div class="identity"><span class="mark"><img src="/opendb.png" alt=""></span><span>Open<strong>DB</strong></span></div>';
const btn = (a, t, i, c = "ghost") =>
  `<button type="button" ${t ? "" : 'aria-label="' + i + '"'} data-act="${a}" class="${c}">${i ? icon(i) : ""}${t}</button>`;
const input = (t, k = "name", type = "text", placeholder = "") =>
  `<label for="${k}">${t}</label><input required id="${k}" name="${k}" type="${type}" placeholder="${placeholder}">`;
let owner,
  projects,
  p,
  tab,
  res,
  item,
  rows,
  database,
  operations,
  offset = 0,
  timer;
const sections = {
  overview: ["Project overview", "house"],
  editor: ["Table editor", "table-2"],
  sql: ["SQL editor", "terminal"],
  databases: ["Databases", "database"],
  schema: ["Schema designer", "network"],
  branches: ["Branches", "git-branch"],
  buckets: ["Storage", "hard-drive"],
  users: ["Authentication", "users"],
  keys: ["API keys", "key-round"],
  advisors: ["Advisors", "shield-check"],
  metrics: ["Observability", "chart-line"],
  activity: ["Logs", "scroll-text"],
  security: ["Security", "shield"],
  developer: ["API playground", "code"],
  backups: ["Backups", "archive"],
  settings: ["Project settings", "settings"],
};
const nouns = {
  projects: "project",
  databases: "database",
  tables: "table",
  buckets: "bucket",
  users: "user",
  keys: "API key",
};
function toast(t) {
  clearTimeout(timer);
  out.hidden = false;
  out.textContent = t;
  timer = setTimeout(() => (out.hidden = true), 3500);
}
async function api(path, method = "GET", body) {
  const resp = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", "X-OpenDB": "console" },
    body: JSON.stringify(body),
  });
  if (resp.status === 401 && path != "/login") {
    login();
    throw Error("Sign in required");
  }
  if (!resp.ok) throw Error((await resp.json()).error);
  return resp.json();
}
function login() {
  clearInterval(studioTimer);
  modal.close();
  modal.replaceChildren();
  owner = null;
  root.innerHTML = `<div class="login"><section><form>${brand}<h1>Sign in</h1><p>Manage your projects, databases and APIs.</p>${input("Owner email", "email", "email", "you@example.com")}${input("Password", "password", "password")}<label>Authenticator code (if enabled)</label><input name="code" autocomplete="one-time-code"><button class="primary">Sign in ${icon("arrow-right")}</button><p class="err"></p></form></section><div class="art">${art}</div></div>`;
  $("form").onsubmit = submit(async (b) => {
    await api("/login", "POST", b);
    await render();
  });
}
function submit(fn) {
  return async (e) => {
    e.preventDefault();
    const f = e.target,
      b = f.querySelector(".primary");
    b.disabled = true;
    try {
      await fn(Object.fromEntries(new FormData(f)));
    } catch (err) {
      f.querySelector(".err").textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
}
function dialog(title, html, action, fn) {
  modal.innerHTML = `<div class="bar"><h2>${title}</h2>${btn("close", "Close", "x")}</div><form>${html}<p class="err"></p><button class="primary">${action}</button></form>`;
  modal.showModal();
  $("dialog form").onsubmit = submit(async (b) => {
    await fn(b);
    modal.close();
    await render();
  });
  modal.querySelector("input,textarea")?.focus();
}
const link = (page = "", k = "") =>
  "#" + [p?.id, page, k].filter(Boolean).join("/");
const go = (h) => {
  if (location.hash === h) return render();
  location.hash = h;
};
const path = () =>
  "/admin/" +
  p.id +
  (database ? "/databases/" + database.id : "") +
  "/" +
  tab +
  "/" +
  item.id +
  "/items";
const card = (a, i, t, d) =>
  btn(a, "<h3>" + esc(t) + "</h3><p>" + esc(d) + "</p>", i, "card");
const copy = (s, t = "Copy") => btn("copy:" + s, t, "copy");
const empty = (i, t, d, b) =>
  `<div class="empty">${icon(i)}<h2>${t}</h2><p>${d}</p>${b}</div>`;
let generation = 0;
async function render() {
  clearInterval(studioTimer);
  const current = ++generation;
  modal.close();
  const hash = location.hash,
    [pid, page, k, tableId] = hash.slice(1).split("/");
  const account = await api("/admin/projects");
  const project = account.projects.find((x) => x.id === pid);
  const resources = project ? await api("/admin/" + pid + "/resources") : [];
  if (current !== generation || hash !== location.hash) return;
  ({ owner, projects } = account);
  p = project;
  tab = p && Object.hasOwn(sections, page) ? page : p ? "overview" : "projects";
  res = resources;
  const legacy =
    page === "tables"
      ? res.find((x) => x.kind === "tables" && x.id === k)
      : null;
  if (page === "tables") tab = "databases";
  database =
    tab === "databases"
      ? res.find(
          (x) => x.kind === "databases" && x.id === (legacy?.databaseId || k),
        )
      : null;
  if (database) tab = "tables";
  item = res.find((x) =>
    tab === "tables"
      ? x.kind === "tables" &&
        x.databaseId === database.id &&
        x.id === (legacy?.id || tableId)
      : tab === "buckets" && x.kind === tab && x.id === k,
  );
  const loaded = item ? await api(path() + "?offset=" + offset) : [];
  if (current !== generation || hash !== location.hash) return;
  const op =
    p &&
    (["security", "overview", "activity"].includes(tab) || tab === "buckets")
      ? await api("/admin/" + p.id + "/operations")
      : null;
  if (current !== generation || hash !== location.hash) return;
  operations = op;
  rows = loaded;
  const nav = Object.entries(sections)
    .map(([a, [t, i]]) =>
      btn(
        "nav:" + a,
        t,
        i,
        (database ? "databases" : tab) === a ? "active" : "ghost",
      ),
    )
    .join("");
  root.innerHTML = `<header>${btn("collapse", "", "menu")}${brand}<span class="version">2.3</span>${p ? '<select aria-label="Switch project" id="projectSwitch">' + projects.map((x) => '<option value="' + x.id + '" ' + (x.id === p.id ? "selected" : "") + ">" + esc(x.label) + "</option>").join("") + "</select>" : ""}${btn("find", "Search", "search")}${btn("theme", "", "sun")}<small>${esc(owner)}</small>${btn("logout", "Sign out", "log-out")}</header><div class="layout"><nav>${btn("home", "Projects", "panels-top-left", p ? "ghost" : "active")}<small>${p ? "Project" : "Workspace"}</small>${p ? nav : btn("new", "New project", "plus")}</nav><main>${p ? '<div class="bar"><div class="flex">' + btn("home", "Projects", "chevron-left") + esc(p.label) + "</div>" + copy(pid, "Project ID") + "</div>" : ""}${content()}</main></div>`;
  attachTools();
  mountStudio();
  if (tab === "metrics") mountMetrics();
  if ($(".search"))
    $(".search").oninput = (e) =>
      document
        .querySelectorAll(".card")
        .forEach(
          (c) =>
            (c.style.display = c.textContent
              .toLowerCase()
              .includes(e.target.value.toLowerCase())
              ? ""
              : "none"),
        );
}
function content() {
  if (tab === "sql") return window.sqlView(p, res, api, render);
  if (tab === "schema") return window.schemaView(p, res, api, render);
  if (tab === "advisors") return window.advisorView(p, res, api, render);
  if (tab === "branches") return window.branchView(p, res, api, render);
  if (tab === "metrics") return metricsView();
  if (tab === "security") return securityView();
  if (tab === "backups") return window.backupView(p, api, render);
  if (tab === "developer") return window.developerView(p, res, api, render);
  if (tab === "activity") return "<h1>Activity</h1><br>" + stats(true);
  const add = btn("new", "Create " + nouns[tab], "plus", "primary");
  if (!p)
    return (
      `<div class="banner">${art}<h1>Your workspace</h1><p>${projects.length} projects / Private console</p></div><div class="bar"><h2>Projects</h2><div class="flex"><input class="search" placeholder="Search projects">${projects.length ? add : ""}</div></div>` +
      (projects.length
        ? '<div class="grid">' +
          projects
            .map((x) =>
              card(
                "project:" + x.id,
                "box",
                x.label,
                "Created " + new Date(x.created).toLocaleDateString(),
              ),
            )
            .join("") +
          "</div>"
        : empty(
            "box",
            "Create your first project",
            "Give each website or app its own database, files and keys.",
            add,
          ))
    );
  if (tab === "overview") return projectHome(res, operations, null);
  if (tab === "editor") return tableDirectory();
  if (tab === "settings")
    return (
      '<h1>Settings</h1><br><div class="panel"><h3>Delete project</h3><p>Permanently erase all project data, files, users and keys.</p>' +
      btn("drop:" + p.id, "Delete project", "trash-2", "danger") +
      "</div>"
    );
  if (tab === "databases") {
    const list = res.filter((x) => x.kind === "databases");
    return (
      '<div class="bar"><h1>Databases</h1>' +
      add +
      '</div><div class="grid">' +
      list
        .map((db) => {
          const tables = res.filter((x) => x.databaseId === db.id);
          return card(
            "db:" + db.id,
            "database",
            db.label,
            tables.length +
              " tables / " +
              tables.reduce((n, x) => n + Number(x.total), 0) +
              " rows",
          );
        })
        .join("") +
      "</div>"
    );
  }
  const crumb = database
    ? '<div class="bar"><div class="flex">' +
      btn("nav:databases", "Databases", "chevron-left") +
      btn("db:" + database.id, esc(database.label), "database") +
      '</div><div class="flex">' +
      copy(database.id, "Database ID") +
      (database.id !== "default" && !item
        ? btn("rename", "Rename", "pencil") +
          (!res.some((x) => x.databaseId === database.id)
            ? btn("drop:" + database.id, "Delete empty database", "trash-2")
            : "")
        : "") +
      "</div></div>"
    : "";
  if (item)
    return (
      crumb +
      (item.columns ? window.dbTools(item, path, api, render) : fileTools()) +
      editor()
    );
  const list = res.filter(
      (x) => x.kind === tab && (!database || x.databaseId === database.id),
    ),
    [title, i] = database ? ["Tables", "table"] : sections[tab];
  return (
    crumb +
    '<div class="bar"><h1>' +
    title +
    "</h1>" +
    (list.length ? add : "") +
    "</div>" +
    (!list.length
      ? empty(
          i,
          "No " + title.toLowerCase() + " yet",
          {
            tables: "Define a table and its columns to start storing rows.",
            users:
              "Only you can create app accounts. They cannot enter this console.",
            keys: "Create server credentials scoped to this project.",
            buckets: "Store private files up to 2 MiB each.",
          }[tab],
          add,
        )
      : list
          .map(
            (x) =>
              `<div class="panel"><div class="bar"><div><h3>${esc(x.label)}</h3><p>${x.columns ? x.total + " rows / " + x.columns.length + " columns" + (x.personal ? " / Personal rows" : "") : tab === "keys" ? (x.write ? "Read and write" : "Read only") + " / " + esc(x.target ? res.find((y) => y.id === x.target)?.label || "Unavailable" : "Project") + (x.expires ? " / Expires " + new Date(x.expires).toLocaleDateString() : "") : tab === "users" ? esc(x.role) + (x.blocked ? " / Blocked" : "") : x.total + " files"}</p></div><div class="flex">${x.columns || tab === "buckets" ? btn("open:" + x.id, "Open", "arrow-right", "") : ""}${tab === "users" ? btn("manage:" + x.id, "Manage", "user") : ""}${copy(x.id, "ID")}${btn("drop:" + x.id, tab === "keys" ? "Revoke" : "Delete", "trash-2")}</div></div></div>`,
          )
          .join(""))
  );
}
function editor() {
  const table = item.columns,
    add = btn("row", table ? "Add row" : "Upload file", "plus", "primary");
  return `<div class="bar"><h1>${esc(item.label)}</h1><div class="flex">${copy(location.origin + path().replace("/admin/", "/v1/"), "API URL")}${table ? "<small>Double-click a cell to edit</small>" + btn("export", "Export", "download") + btn("import", "Import", "upload") : ""}${add}</div></div><div class="panel"><table><thead><tr>${table ? table.map((c) => "<th>" + esc(c.name) + " / " + c.type + "</th>").join("") : "<th>File</th><th>Bytes</th>"}<th>Actions</th></tr></thead><tbody>${rows.map((x, n) => "<tr>" + (table ? table.map((c, j) => sheetCell(n, j, x.data[c.name])).join("") : "<td>" + esc((x.data?.folder || "Root") + " / " + x.label) + "</td><td>" + x.bytes + "</td>") + '<td><div class="flex">' + copy(x.id, "ID") + (table ? btn("row:" + n, "Edit", "pencil") : '<a download href="' + path() + "/" + x.id + '">Download</a>' + btn("preview:" + x.id, "Preview", "image") + btn("share:" + x.id, "Share", "link")) + btn("remove:" + x.id, "Delete", "trash-2") + "</div></td></tr>").join("")}</tbody></table>${rows.length ? "" : "<p>No entries on this page.</p>"}</div><div class="flex">${offset ? btn("prev", "Previous", "arrow-left") : ""}Page ${offset / 100 + 1}${rows.length === 100 ? btn("next", "Next", "arrow-right") : ""}</div>`;
}
function create() {
  let extra =
    {
      tables:
        '<label>Columns / one name:type per line</label><textarea name="schema" required>title:string\nprice:number\nactive:boolean</textarea><label><input type="checkbox" name="personal"> Allow app users to manage their own rows</label>',
      keys: tab === "keys" ? keyFields() : "",
      users: input("Password / 14+ characters", "password", "password"),
    }[tab] || "";
  dialog(
    "Create " + nouns[tab],
    input(
      tab === "users" ? "Email" : "Name",
      "name",
      tab === "users" ? "email" : "text",
    ) + extra,
    "Create",
    async (b) => {
      const result = await api(
        p ? "/admin/" + p.id + "/" + tab : "/admin/projects",
        "POST",
        {
          ...b,
          databaseId: database?.id,
          write: !!b.write,
          personal: !!b.personal,
          columns: b.schema
            ?.trim()
            .split("\n")
            .map((line) => {
              const [name, type] = line.trim().split(":");
              return { name, type };
            }),
        },
      );
      if (!p) location.hash = result.id;
      if (tab === "databases") location.hash = link("databases", result.id);
      if (result.key) {
        modal.innerHTML =
          "<h2>Save your secret key</h2><p>Shown once. Store it on your server.</p><br><code>" +
          result.key +
          "</code><br><br>" +
          copy(result.key) +
          btn("done", "Done");
        modal.showModal();
        await new Promise((resolve) =>
          modal.addEventListener("close", resolve, { once: true }),
        );
        modal.replaceChildren();
      }
    },
  );
}
function edit(n) {
  if (item.columns) return window.dbEdit(item, rows[n], path, api, render);
  return dialog(
    "Upload files",
    '<input type="file" name="file" multiple required><label>Folder</label><input name="folder" value="Root">',
    "Upload",
    (b) => uploadFiles(modal.querySelector("[type=file]").files, b.folder),
  );
}
document.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  const [a, ...parts] = act.split(":"),
    v = parts.join(":");
  try {
    switch (a) {
      case "theme":
        document.body.classList.toggle("light");
        localStorage.setItem(
          "theme",
          document.body.classList.contains("light") ? "light" : "dark",
        );
        return;
      case "collapse":
        document.body.classList.toggle("compact");
        return;
      case "refresh":
        return await render();
      case "find":
        return finder();
      case "jump":
        return go(link(v));
      case "manage":
        return manageUser(v);
      case "session":
        return dialog(
          "Revoke session",
          "<p>This signs out that session immediately.</p>",
          "Revoke",
          () => api("/admin/" + p.id + "/sessions/" + v, "DELETE"),
        );
      case "visibility":
        return dialog(
          "Change bucket access",
          item.public
            ? "Public URLs will stop working."
            : "Anyone with a file URL can download that file.",
          "Confirm",
          () =>
            api(
              "/admin/" + p.id + "/buckets/" + item.id + "/visibility",
              "PUT",
              { public: !item.public },
            ),
        );
      case "share": {
        const x = await api(
          "/admin/" + p.id + "/buckets/" + item.id + "/" + v + "/share",
        );
        return dialog(
          item.public ? "Public link" : "Link expires in one hour",
          "<code>" +
            esc(location.origin + x.url) +
            "</code>" +
            copy(location.origin + x.url),
          "Done",
          () => {},
        );
      }
      case "preview":
        return dialog(
          "Image preview",
          '<img alt="Image preview unavailable" src="/admin/' +
            p.id +
            "/buckets/" +
            item.id +
            "/" +
            v +
            '/preview">',
          "Close",
          () => {},
        );
      case "close":
      case "done":
        return modal.close();
      case "logout":
        await api("/admin/logout", "POST");
        return login();
      case "home":
        return go("#");
      case "project":
        return go("#" + v);
      case "nav":
        return go(link(v));
      case "db":
        return go(link("databases", v));
      case "rename":
        return dialog("Rename database", input("Name"), "Save", (b) =>
          api("/admin/" + p.id + "/databases/" + database.id, "PUT", b),
        );
      case "open":
        return go(
          database ? link("databases", database.id + "/" + v) : link(tab, v),
        );
      case "copy":
        await navigator.clipboard.writeText(v);
        if (modal.open) e.target.closest("button").textContent = "Copied";
        else toast("Copied");
        return;
      case "new":
        return create();
      case "row":
        return edit(v);
      case "prev":
      case "next":
        offset += a === "next" ? 100 : -100;
        return await render();
      case "drop":
      case "remove":
        return dialog(
          "Confirm deletion",
          "<p>This permanently deletes " +
            esc(
              a === "remove"
                ? "this entry"
                : tab === "settings"
                  ? p.label
                  : res.find((x) => x.id === v).label,
            ) +
            " and its contents.</p>" +
            input("Type DELETE to confirm"),
          "Delete",
          async (b) => {
            if (b.name !== "DELETE") throw Error("Type DELETE");
            await api(
              a === "remove"
                ? path() + "/" + v
                : tab === "settings"
                  ? "/admin/projects/" + v
                  : "/admin/" + p.id + "/resources/" + v,
              "DELETE",
            );
            if (tab === "settings") location.hash = "";
            if (database?.id === v) location.hash = link("databases");
          },
        );
      case "export": {
        let all = [],
          batch;
        do {
          batch = await api(path() + "?offset=" + all.length);
          all.push(...batch);
        } while (batch.length === 100);
        const l = document.createElement("a");
        l.download = "rows.json";
        l.href = URL.createObjectURL(
          new Blob([
            JSON.stringify(
              all.map((x) => x.data),
              null,
              2,
            ),
          ]),
        );
        l.click();
        setTimeout(() => URL.revokeObjectURL(l.href), 5000);
        return;
      }
      case "import":
        return dialog(
          "Append JSON rows",
          '<p>Paste an array of row objects. Saved rows remain if a later row fails. Ownership and IDs are not imported.</p><textarea required name="json"></textarea>',
          "Import",
          async (b) => {
            let list = JSON.parse(b.json);
            if (!Array.isArray(list)) throw Error("Expected array");
            let count = 0;
            try {
              for (const data of list) {
                await api(path(), "POST", data);
                count++;
              }
            } catch (err) {
              throw Error(count + " saved. " + err.message);
            }
          },
        );
    }
  } catch (err) {
    toast(err.message);
  }
});
function refresh() {
  offset = 0;
  render().catch((e) => {
    if (owner || !$("form")) toast(e.message);
  });
}
if (localStorage.getItem("theme") !== "dark")
  document.body.classList.add("light");
window.onhashchange = refresh;
refresh();
