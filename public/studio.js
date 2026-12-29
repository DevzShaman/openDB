let studioTimer,
  studioDays = 7;
function tableDirectory() {
  const list = res.filter((x) => x.kind === "tables");
  return (
    '<div class="bar"><h1>Table editor</h1>' +
    btn("nav:databases", "Manage databases", "database", "") +
    '</div><div class="bar"><input id="filterTables" placeholder="Find a table or database" aria-label="Filter tables"></div><div class="panel"><table><thead><tr><th>Table</th><th>Database</th><th>Columns</th><th>Rows</th><th></th></tr></thead><tbody>' +
    list
      .map(
        (x) =>
          "<tr><td>" +
          esc(x.label) +
          "</td><td>" +
          esc(res.find((y) => y.id === x.databaseId)?.label) +
          "</td><td>" +
          x.columns.length +
          "</td><td>" +
          x.total +
          "</td><td>" +
          btn(
            "jump:databases/" + x.databaseId + "/" + x.id,
            "Edit table",
            "arrow-right",
          ) +
          "</td></tr>",
      )
      .join("") +
    '</tbody></table><p id="emptyTables" ' +
    (list.length ? "hidden" : "") +
    ">No matching tables. Create tables inside a database.</p></div>"
  );
}
function projectHome(data, op, backup) {
  const by = (k) => data.filter((x) => x.kind === k),
    tables = by("tables"),
    dbs = by("databases"),
    files = by("buckets");
  const total = (set, key = "total") =>
    set.reduce((a, x) => a + Number(x[key] || 0), 0);
  const metric = (route, i, title, value) =>
    btn(
      "nav:" + route,
      icon(i) +
        "<span><small>" +
        title +
        "</small><strong>" +
        esc(value) +
        "</strong></span>",
      null,
      "metric",
    );
  const tiles = [
    ["editor", "table-2", "Table editor", "Browse rows"],
    ["users", "users", "Authentication", "Manage users"],
    ["buckets", "hard-drive", "Storage", "Browse files"],
    ["developer", "terminal", "API playground", "Test requests"],
    ["developer", "network", "MCP", "Get schema"],
    ["keys", "key-round", "API keys", "Manage access"],
  ];
  const start = Math.floor(Date.now() / 86400000);
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = start - 6 + i;
    return {
      day,
      hits: 0,
      errors: 0,
      ...op.series.find((x) => +x.day === day),
    };
  }).slice(-studioDays);
  const hits = total(days, "hits"),
    errors = total(days, "errors"),
    high = Math.max(1, ...days.map((d) => +d.hits));
  const endpoint = location.origin + "/v1/" + p.id;
  const current = backup?.snapshots?.[0];
  return `<section id="studio"><div class="intro"><div><div class="studioTitle"><h1>${esc(p.label)}</h1><span id="pulse" role="status">Connected</span></div><div class="endpoint"><code>${esc(endpoint)}</code>${copy(endpoint)}</div>
<div class="metrics">${metric("databases", "database", "Databases", dbs.length)}${metric("editor", "table-2", "Tables", tables.length + " / " + total(tables) + " rows")}${metric("users", "users", "App users", by("users").length)}${metric("buckets", "hard-drive", "Files", total(files) + " / " + (total(files, "size") / 1024).toFixed(1) + " KiB")}${metric("keys", "key-round", "Active keys", by("keys").filter((x) => !x.expires || x.expires > Date.now()).length)}${metric("backups", "archive", "Last snapshot", !backup ? "Checking..." : backup.failed ? "Unavailable" : current ? new Date(+current.created).toLocaleDateString() : "None yet")}</div></div>
<div class="map"><small>PROJECT DATABASES</small><div class="origin">${icon("server")}<div><strong>Primary database</strong><p>MySQL / Shared connection</p></div></div><div class="branches">${dbs.map((d) => btn("db:" + d.id, "<span>" + esc(d.label) + "</span><small>" + tables.filter((t) => t.databaseId === d.id).length + " tables</small>", "database", "node")).join("")}</div></div></div>
<div class="bar"><h2>Quick access</h2><small id="synced">Updated ${new Date().toLocaleTimeString()} / 30s refresh</small></div><div class="quick">${tiles.map(([route, i, t, h]) => btn("nav:" + route, "<strong>" + t + "</strong><small>" + h + "</small>", i, "tile")).join("")}</div>
<div class="bar"><h2>API traffic</h2><select id="period" aria-label="Traffic period">${[1, 3, 7].map((n) => '<option value="' + n + '" ' + (studioDays === n ? "selected" : "") + ">" + (n === 1 ? "Today" : "Last " + n + " days") + " / UTC</option>").join("")}</select></div>
<div class="traffic"><div><small>Requests</small><h2>${hits}</h2><small>Success rate</small><h2>${hits ? (((hits - errors) * 100) / hits).toFixed(1) + "%" : "N/A"}</h2><p>${errors} errors</p></div>
<div class="histogram">${days.map((d) => `<div title="${d.hits} requests, ${d.errors} errors"><strong>${d.hits}</strong><svg viewBox="0 0 60 96" aria-hidden="true"><rect x="8" width="44" y="${96 - (94 * d.hits) / high}" height="${(94 * d.hits) / high}" fill="#e0786b"/><rect x="8" width="44" y="${96 - (94 * (d.hits - d.errors)) / high}" height="${(94 * (d.hits - d.errors)) / high}" fill="#2563eb"/></svg><small>${new Date(d.day * 86400000).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}</small></div>`).join("")}</div></div></section>`;
}
function mountStudio() {
  clearInterval(studioTimer);
  document
    .querySelectorAll("nav button")
    .forEach((b) => (b.title = b.innerText));
  if ($("#filterTables"))
    $("#filterTables").oninput = (e) => {
      const rows = [...document.querySelectorAll("main tbody tr")];
      rows.forEach(
        (r) =>
          (r.hidden = !r.textContent
            .toLowerCase()
            .includes(e.target.value.toLowerCase())),
      );
      $("#emptyTables").hidden = rows.some((r) => !r.hidden);
    };
  if (!$("#studio")) return;
  const base = "/admin/" + p.id,
    gen = generation;
  let busy = false,
    last = null;
  const draw = () => {
    if (gen !== generation || !$("#studio")) return;
    $("#studio").outerHTML = projectHome(res, operations, last);
    $("#period").onchange = (e) => {
      studioDays = Number(e.target.value);
      draw();
    };
  };
  async function update(initial = false) {
    if (
      busy ||
      document.hidden ||
      modal.open ||
      gen !== generation ||
      !$("#studio")
    )
      return;
    busy = true;
    try {
      const [data, op, b] = await Promise.all([
        initial ? res : api(base + "/resources"),
        initial ? operations : api(base + "/operations"),
        api(base + "/backup/list").catch(() => ({ failed: true })),
      ]);
      if (gen !== generation || !$("#studio")) return;
      res = data;
      operations = op;
      last = b;
      draw();
    } catch {
      if (gen === generation && $("#pulse")) {
        $("#pulse").textContent = "Refresh failed";
        $("#pulse").className = "stale";
        $("#synced").textContent = "Showing last known data";
      }
    } finally {
      busy = false;
    }
  }
  update(true);
  studioTimer = setInterval(() => update(), 30000);
}
