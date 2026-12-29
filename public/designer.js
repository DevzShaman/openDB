(() => {
  const h = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const tables = (res) => res.filter((x) => x.kind === "tables");
  const label = (t, res) =>
    (res.find((x) => x.id === t.databaseId)?.label || "Default") +
    " / " +
    t.label;
  const jump = (t) =>
    '<button data-act="jump:databases/' +
    h(t.databaseId) +
    "/" +
    h(t.id) +
    '">Open table</button>';
  const field = (t, c) =>
    '<button type="button" class="sd-field" data-sd-field="' +
    h(c.name) +
    '" ' +
    (c.type === "relation" ? 'title="Edit relationship"' : "disabled") +
    '><i class="icon-' +
    (c.type === "relation"
      ? "link"
      : c.unique
        ? "key-round"
        : c.indexed
          ? "search"
          : "hash") +
    '"></i><span>' +
    h(c.name) +
    "</span><small>" +
    h(c.type) +
    (c.required === false ? "?" : "") +
    "</small></button>";
  window.schemaView = (p, res, api, render) => {
    const list = tables(res),
      count = list
        .flatMap((t) => t.columns)
        .filter((c) => c.type === "relation").length;
    if (!list.length)
      return '<h1>Schema designer</h1><div class="empty"><p>Create a table to start drawing relationships.</p><button data-act="nav:databases">Databases</button></div>';
    const key = "lb-diagram:" + p.id;
    queueMicrotask(() => {
      const area = document.getElementById("sd-canvas");
      if (!area || area.dataset.project !== p.id) return;
      const nodes = [...area.querySelectorAll(".sd-node")],
        svg = area.querySelector("svg"),
        matrix = new Map(nodes.map((n) => [n.dataset.table, n]));
      let saved = {};
      try {
        saved = JSON.parse(localStorage.getItem(key)) || {};
      } catch {}
      function place(n, x, y) {
        n.style.left = Math.min(50000, Math.max(8, x)) + "px";
        n.style.top = Math.min(100000, Math.max(8, y)) + "px";
      }
      function draw() {
        area.style.width =
          Math.max(
            area.parentElement.clientWidth,
            ...nodes.map((n) => n.offsetLeft + n.offsetWidth + 28),
          ) + "px";
        area.style.height =
          Math.max(
            area.parentElement.clientHeight,
            ...nodes.map((n) => n.offsetTop + n.offsetHeight + 40),
          ) + "px";
        let lines = "";
        for (const t of list) {
          const node = matrix.get(t.id);
          for (const c of t.columns.filter((c) => c.type === "relation")) {
            const target = matrix.get(c.target);
            if (!target) continue;
            const f = [...node.querySelectorAll("[data-sd-field]")].find(
              (x) => x.dataset.sdField === c.name,
            );
            const right = target.offsetLeft >= node.offsetLeft;
            const x = node.offsetLeft + (right ? node.offsetWidth : 0),
              y = node.offsetTop + f.offsetTop + f.offsetHeight / 2;
            const end = target.offsetLeft + (right ? 0 : target.offsetWidth),
              ey = target.offsetTop + 28;
            const s = right ? 1 : -1,
              d = Math.max(50, Math.abs(end - x) / 2);
            const path =
              target === node
                ? "M " +
                  x +
                  " " +
                  y +
                  " C " +
                  (x + 40) +
                  " " +
                  y +
                  " " +
                  (x + 40) +
                  " " +
                  ey +
                  " " +
                  x +
                  " " +
                  ey
                : "M " +
                  x +
                  " " +
                  y +
                  " C " +
                  (x + s * d) +
                  " " +
                  y +
                  " " +
                  (end - s * d) +
                  " " +
                  ey +
                  " " +
                  end +
                  " " +
                  ey;
            lines +=
              '<path d="' +
              path +
              '"/><circle cx="' +
              x +
              '" cy="' +
              y +
              '" r="4"/>';
          }
        }
        svg.innerHTML = lines;
      }
      function layout() {
        const cols = Math.max(
          1,
          Math.min(5, Math.floor(area.parentElement.clientWidth / 315)),
        );
        const heights = Array(cols).fill(25);
        nodes.forEach((n, i) => {
          const k = i % cols,
            [x, y] = saved[n.dataset.table] || [24 + 322 * k, heights[k]];
          place(n, x, y);
          heights[k] = y + n.offsetHeight + 60;
        });
        draw();
      }
      function persist() {
        try {
          localStorage.setItem(
            key,
            JSON.stringify(
              Object.fromEntries(
                nodes.map((n) => [
                  n.dataset.table,
                  [n.offsetLeft, n.offsetTop],
                ]),
              ),
            ),
          );
        } catch {}
      }
      layout();
      area.parentElement.parentElement.querySelector(
        "[data-sd-reset]",
      ).onclick = () => {
        saved = {};
        layout();
        persist();
        area.parentElement.scrollTo(0, 0);
      };
      nodes.forEach((n, i) => {
        const grip = n.querySelector(".sd-grip");
        let drag;
        grip.onpointerdown = (e) => {
          if (e.button !== 0) return;
          grip.setPointerCapture(e.pointerId);
          drag = [e.clientX - n.offsetLeft, e.clientY - n.offsetTop];
          n.classList.add("sd-drag");
        };
        grip.onpointermove = (e) => {
          if (!drag) return;
          place(n, e.clientX - drag[0], e.clientY - drag[1]);
          draw();
        };
        grip.onlostpointercapture = () => {
          drag = null;
          n.classList.remove("sd-drag");
          persist();
        };
        grip.onkeydown = (e) => {
          const delta = {
            ArrowLeft: [-16, 0],
            ArrowRight: [16, 0],
            ArrowUp: [0, -16],
            ArrowDown: [0, 16],
          }[e.key];
          if (!delta) return;
          e.preventDefault();
          place(n, n.offsetLeft + delta[0], n.offsetTop + delta[1]);
          draw();
          persist();
        };
        n.onclick = (e) => {
          const b = e.target.closest("[data-sd-field],[data-sd-add]");
          if (!b || b.disabled) return;
          const t = list[i],
            old = t.columns.find((c) => c.name === b.dataset.sdField);
          const dialog = document.createElement("dialog");
          dialog.innerHTML =
            '<form><div class="bar"><h2>' +
            (old ? "Edit" : "New") +
            ' relationship</h2><button type="button" aria-label="Close">Close</button></div><p>' +
            h(label(t, res)) +
            '</p><label>Column name<input name="column" required pattern="[a-zA-Z][a-zA-Z0-9_]{0,49}" value="' +
            h(old?.name) +
            '" ' +
            (old ? "readonly" : "") +
            '></label><label>References the row ID of<select name="link">' +
            list
              .map(
                (x) =>
                  '<option value="' +
                  h(x.id) +
                  '" ' +
                  (old?.target === x.id ? "selected" : "") +
                  ">" +
                  h(label(x, res)) +
                  "</option>",
              )
              .join("") +
            '</select></label><label><input name="required" type="checkbox" ' +
            (old && old.required !== false ? "checked" : "") +
            '> Required</label><label><input name="indexed" type="checkbox" ' +
            (!old || old.indexed ? "checked" : "") +
            " " +
            (old?.unique ? "disabled" : "") +
            '> Index for equality queries</label><p>Existing rows are validated. New relationships should be optional on populated tables.</p><p class="err" role="alert"></p><button class="primary">Save relationship</button></form>';
          document.body.append(dialog);
          dialog.onclose = () => dialog.remove();
          dialog.querySelector("button").onclick = () => dialog.close();
          dialog.querySelector("form").onsubmit = async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget),
              button = dialog.querySelector(".primary");
            const next = {
              ...old,
              name: data.get("column"),
              target: data.get("link"),
              required: data.has("required"),
              indexed: data.has("indexed") || !!old?.unique,
              type: "relation",
            };
            const columns = old
              ? t.columns.map((c) => (c === old ? next : c))
              : [...t.columns, next];
            button.disabled = true;
            try {
              await api("/admin/" + p.id + "/schema/" + t.id, "PUT", {
                original: t.columns,
                columns,
              });
              dialog.close();
              await render();
            } catch (error) {
              dialog.querySelector(".err").textContent = error.message;
              button.disabled = false;
            }
          };
          dialog.showModal();
        };
      });
    });
    return (
      '<section><div class="bar"><h1>Schema designer</h1><button data-sd-reset>Reset layout</button></div><p>' +
      list.length +
      " tables / " +
      count +
      ' relationships / Drag headings or move with arrow keys. Select a relationship to edit it.</p><br><div class="sd-frame"><div id="sd-canvas" data-project="' +
      h(p.id) +
      '"><svg aria-hidden="true"></svg>' +
      list
        .map(
          (t) =>
            '<article class="sd-node" data-table="' +
            h(t.id) +
            '"><button class="sd-grip" title="Drag or use arrow keys"><i class="icon-grip-vertical"></i><span>' +
            h(label(t, res)) +
            "</span></button>" +
            t.columns.map((c) => field(t, c)).join("") +
            "<footer><button data-sd-add>+ Relation</button>" +
            jump(t) +
            "</footer></article>",
        )
        .join("") +
      "</div></div></section>"
    );
  };
  window.advisorView = (p, res, api, render) => {
    const rows = [];
    function issue(title, body, link, level = "Review") {
      rows.push(
        '<div class="panel"><div class="bar"><div><small>' +
          level +
          "</small><h3>" +
          h(title) +
          "</h3><p>" +
          h(body) +
          "</p></div>" +
          link +
          "</div></div>",
      );
    }
    for (const t of tables(res)) {
      for (const c of t.columns) {
        const col = label(t, res) + " / " + c.name;
        if (c.target && !res.some((x) => x.id === c.target))
          issue(
            "Missing relationship target",
            col +
              " points to a missing resource. Repair the column before writing new rows.",
            jump(t),
            "Action needed",
          );
        if (
          !c.indexed &&
          (["relation", "file"].includes(c.type) ||
            (/(_id|Id)$/.test(c.name) &&
              ["integer", "string"].includes(c.type)))
        )
          issue(
            "Consider an equality index",
            col +
              " is unindexed. Index this field if you filter by exact values frequently.",
            jump(t),
            "Performance",
          );
      }
      if (t.total > 1000)
        issue(
          "Plan offline schema changes",
          label(t, res) +
            " exceeds the 1,000-row online migration limit. Back up before editing the schema.",
          jump(t),
        );
    }
    for (const x of res) {
      if (x.kind === "keys" && x.write && !x.target && !x.expires)
        issue(
          "Project-wide write key",
          x.label +
            " has no expiry. Replace it with a scoped, expiring key if possible.",
          '<button data-act="nav:keys">Review keys</button>',
          "Security",
        );
      if (x.kind === "buckets" && x.public)
        issue(
          "Public file access",
          x.label +
            " allows anyone with the URL to download files. Verify that all files are public.",
          '<button data-act="jump:buckets/' +
            h(x.id) +
            '">Review files</button>',
          "Security",
        );
    }
    queueMicrotask(async () => {
      const box = document.getElementById("sd-backup");
      if (!box) return;
      try {
        const { schedule, snapshots } = await api(
          "/admin/" + p.id + "/backup/list",
        );
        box.textContent = schedule?.problem
          ? "Schedule error: " + schedule.problem
          : !snapshots.length
            ? "No saved snapshots. Take a snapshot and download a separate copy."
            : !schedule
              ? "Snapshots exist. Daily backups are disabled."
              : Date.now() - Number(snapshots[0].created) > 172800000
                ? "Latest snapshot is more than 48 hours old. Check the schedule."
                : "Recent snapshot available. Keep an independent download too.";
      } catch {
        box.textContent = "Could not check snapshots. Review backups manually.";
      }
    });
    return (
      '<div class="bar"><h1>Advisors</h1><button data-act="refresh">Run checks</button></div><p>Checks project metadata and snapshots. Index suggestions are based on schema, not query frequency.</p><br><div class="panel"><div class="bar"><div><h3>Backup coverage</h3><p id="sd-backup">Checking snapshots...</p></div><button data-act="nav:backups">Backups</button></div></div>' +
      (rows.join("") ||
        '<div class="panel">No schema, public bucket or API key warnings found.</div>')
    );
  };
})();
