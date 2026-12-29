(() => {
  let active;
  const h = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const types =
    "string number integer decimal currency email phone date datetime boolean enum array json relation file point".split(
      " ",
    );
  const objects = ["json", "array", "point"];
  const numeric = ["integer", "number", "decimal", "currency"];
  const options = (list, value) =>
    list
      .map(
        (x) =>
          "<option " +
          (x === value ? "selected" : "") +
          ' value="' +
          h(x) +
          '">' +
          h(x) +
          "</option>",
      )
      .join("");
  const btn = (a, t) =>
    '<button type="button" data-db="' + a + '">' + h(t) + "</button>";
  function popup(title, html, action, onSave) {
    const d = document.createElement("dialog");
    d.className = "db-dialog";
    d.innerHTML =
      '<div class="bar"><h2>' +
      h(title) +
      '</h2><button type="button" aria-label="Close">Close</button></div><form>' +
      html +
      '<p class="err" role="alert"></p>' +
      (action ? '<button class="primary">' + h(action) + "</button>" : "") +
      "</form>";
    d.querySelector("button").onclick = () => d.close();
    d.onclose = () => d.remove();
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (!onSave) return;
      const f = e.target,
        b = f.querySelector("button.primary");
      b.disabled = true;
      try {
        await onSave(new FormData(f), f);
        d.close();
      } catch (err) {
        f.querySelector(".err").textContent = err.message;
      } finally {
        b.disabled = false;
      }
    };
    document.body.append(d);
    d.showModal();
    return d;
  }
  function parse(c, v) {
    if (v === "" && c.required === false) return null;
    if (objects.includes(c.type)) return JSON.parse(v);
    if (numeric.includes(c.type)) {
      if (v === "" || !Number.isFinite(Number(v)))
        throw Error("Enter a number for " + c.name);
      return Number(v);
    }
    if (c.type === "boolean") {
      if (!["true", "false"].includes(v))
        throw Error("Expected true or false for " + c.name);
      return v === "true";
    }
    return v;
  }
  function field(c, i, value) {
    const v = value === undefined ? c.default : value,
      n = 'name="c' + i + '"';
    const label =
      "<label>" +
      h(c.name) +
      " / " +
      h(c.type) +
      (c.required === false ? " (optional)" : "") +
      "</label>";
    if (c.type === "enum" || c.type === "boolean")
      return (
        label +
        "<select " +
        n +
        ">" +
        options(
          [
            ...(c.required === false ? [""] : []),
            ...(c.options || ["false", "true"]),
          ],
          String(v ?? ""),
        ) +
        "</select>"
      );
    if (objects.includes(c.type))
      return (
        label +
        "<textarea " +
        n +
        ">" +
        h(v == null ? "" : JSON.stringify(v)) +
        "</textarea>"
      );
    if (c.type === "string" && String(v ?? "").includes("\n"))
      return label + "<textarea " + n + ">" + h(v) + "</textarea>";
    const type = numeric.includes(c.type)
      ? "number"
      : ["date", "email"].includes(c.type)
        ? c.type
        : "text";
    return (
      label +
      "<input " +
      n +
      ' type="' +
      type +
      '" step="any" value="' +
      h(v) +
      '">' +
      (c.target ? "<small>Row or file ID from " + h(c.target) + "</small>" : "")
    );
  }
  window.dbEdit = (item, row, path, api, render) => {
    const url = path();
    popup(
      row ? "Edit row" : "Add row",
      item.columns.map((c, i) => field(c, i, row?.data[c.name])).join(""),
      "Save",
      async (f) => {
        const data = Object.fromEntries(
          item.columns.map((c, i) => [c.name, parse(c, f.get("c" + i))]),
        );
        await api(url + (row ? "/" + row.id : ""), row ? "PUT" : "POST", data);
        await render();
      },
    );
  };
  window.dbTools = (item, path, api, render) => {
    const url = path(),
      pid = url.split("/")[2];
    active = {
      item,
      url,
      api,
      render,
      base: "/admin/" + pid + "/schema/" + item.id,
    };
    return (
      '<div class="bar">' +
      btn("columns", "Columns & indexes") +
      btn("query", "Search & filter") +
      btn("csv", "Export CSV") +
      btn("import", "Import CSV") +
      btn("trash", "Row trash") +
      "</div>"
    );
  };
  function schemaUI({ item, base, api, render }) {
    const cols = structuredClone(item.columns);
    const d = popup(
      "Columns & indexes",
      '<p>Use a default or mark new fields optional for existing rows. Rename and remove only on empty tables. Changes are validated together.</p><div class="db-cols"></div><br>' +
        btn("add", "Add column"),
      "Save schema",
      async (_, f) => {
        const columns = [...f.querySelectorAll("details")].map((section) => {
          const input = (k) => section.querySelector('[name="' + k + '"]');
          const c = {
            name: input("name").value,
            type: input("type").value,
            required: input("required").checked,
            indexed: input("index").checked,
            unique: input("unique").checked,
          };
          if (c.type === "enum")
            c.options = input("options")
              .value.split(",")
              .map((x) => x.trim())
              .filter(Boolean);
          if (["file", "relation"].includes(c.type))
            c.target = input("target").value;
          if (input("default").value !== "")
            c.default = parse(c, input("default").value);
          return c;
        });
        await api(base, "PUT", { columns, original: item.columns });
        await render();
      },
    );
    const add = (c) => {
      const el = document.createElement("details");
      el.open = !c.name;
      const box = (k, t, on) =>
        '<label><input name="' +
        k +
        '" type="checkbox" ' +
        (on ? "checked" : "") +
        "> " +
        t +
        "</label>";
      el.innerHTML =
        "<summary>" +
        h(c.name || "New column") +
        " / " +
        h(c.type) +
        (c.unique ? " / Unique" : c.indexed ? " / Indexed" : "") +
        '</summary><label>Name</label><input name="name" value="' +
        h(c.name) +
        '" ' +
        (c.name && Number(item.total) ? "readonly" : "") +
        '><label>Type</label><select name="type">' +
        options(types, c.type) +
        "</select>" +
        box("required", "Required", c.required !== false) +
        box("index", "Index for exact matches", c.indexed) +
        box("unique", "Unique", c.unique) +
        '<label>Default value</label><input name="default" value="' +
        h(objects.includes(c.type) ? JSON.stringify(c.default) : c.default) +
        '"><label>Enum options, comma separated<input name="options" value="' +
        h(c.options?.join(",")) +
        '"></label><label>Target table or bucket ID<input name="target" value="' +
        h(c.target) +
        '"></label>' +
        (!c.name || !Number(item.total) ? btn("remove", "Remove column") : "");
      const select = el.querySelector("select");
      select.onchange = () => {
        el.querySelector("[name=options]").parentNode.hidden =
          select.value !== "enum";
        el.querySelector("[name=target]").parentNode.hidden = ![
          "file",
          "relation",
        ].includes(select.value);
      };
      select.onchange();
      el.querySelector("button")?.addEventListener("click", () => el.remove());
      d.querySelector(".db-cols").append(el);
    };
    cols.forEach(add);
    d.querySelector("[data-db=add]").onclick = () =>
      add({ type: "string", required: false });
  }
  function queryUI({ item, url, api }) {
    const names = item.columns.map((c) => c.name);
    const d = popup(
      "Search & filter",
      '<label>Search all values</label><input name="q"><label>Filter column</label><select name="field">' +
        options(["", ...names]) +
        '</select><label>Operator</label><select name="op">' +
        options(["eq", "ne", "contains", "lt", "lte", "gt", "gte"]) +
        '</select><label>Value</label><input name="value"><label>Order by (blank for creation time)</label><select name="sort">' +
        options(["", ...names]) +
        '</select><label>Direction</label><select name="dir">' +
        options(["desc", "asc"]) +
        '</select><label>Offset</label><input name="offset" type="number" min="0" value="0">' +
        btn("search", "Run query") +
        '<div class="db-results"></div>',
    );
    const f = d.querySelector("form");
    f.onsubmit = async (e) => {
      e.preventDefault();
      const result = f.querySelector(".db-results");
      try {
        const rows = await api(
          url + "?" + new URLSearchParams(new FormData(f)),
        );
        result.innerHTML =
          "<p>" +
          rows.length +
          " results (up to 100 per page)</p>" +
          rows
            .map(
              (x) =>
                '<div class="panel"><code>' +
                h(x.id) +
                "</code><p>" +
                h(JSON.stringify(x.data)) +
                "</p></div>",
            )
            .join("");
      } catch (err) {
        result.textContent = err.message;
      }
    };
    d.querySelector("[data-db=search]").onclick = () => f.requestSubmit();
  }
  function parseCSV(text) {
    let rows = [],
      row = [],
      v = "",
      quoted = false;
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') {
          v += '"';
          i++;
        } else quoted = !quoted;
      } else if (!quoted && c === ",") {
        row.push(v);
        v = "";
      } else if (!quoted && /[\r\n]/.test(c)) {
        if (c === "\r" && text[i + 1] === "\n") i++;
        rows.push([...row, v]);
        row = [];
        v = "";
      } else v += c;
    }
    if (quoted) throw Error("Unclosed quote");
    if (row.length || v) rows.push([...row, v]);
    return rows;
  }
  function importCSV({ item, url, api, render }) {
    popup(
      "Import CSV",
      '<p>Upload UTF-8 CSV with matching column headers. Up to 100 rows, saved together.</p><input type="file" name="file" accept=".csv" required>',
      "Append rows",
      async (f) => {
        const file = f.get("file");
        if (file.size > 2 * 1024 * 1024) throw Error("Limit 2 MiB");
        const [headers, ...rows] = parseCSV(await file.text());
        if (!headers || new Set(headers).size !== headers.length)
          throw Error("Check column headers");
        const cols = headers.map((k) => item.columns.find((c) => c.name === k));
        if (cols.some((c) => !c)) throw Error("Unknown column header");
        const data = rows.map((row) => {
          if (row.length !== cols.length)
            throw Error("Mismatched column count");
          return Object.fromEntries(
            cols.map((c, i) => [c.name, parse(c, row[i])]),
          );
        });
        await api(url + "/batch", "POST", data);
        await render();
      },
    );
  }
  async function exportCSV({ item, url, api }) {
    const csv = (v) => {
      let t =
        typeof v === "object" && v != null
          ? JSON.stringify(v)
          : String(v ?? "");
      if (typeof v === "string" && /^\s*[=+@-]/.test(t)) t = "'" + t;
      return '"' + t.replaceAll('"', '""') + '"';
    };
    const data = [item.columns.map((c) => csv(c.name)).join(",")];
    for (let offset = 0; ; offset += 100) {
      const rows = await api(url + "?offset=" + offset);
      for (const row of rows)
        data.push(item.columns.map((c) => csv(row.data[c.name])).join(","));
      if (rows.length < 100) break;
    }
    const a = document.createElement("a");
    a.download = "rows.csv";
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF" + data.join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function trash({ base, api, render }) {
    const items = await api(base + "/trash");
    const d = popup(
      "Row trash",
      "<p>Recently deleted rows, kept for up to 30 days while this table exists.</p>" +
        items
          .map(
            (x, i) =>
              '<div class="panel"><p>' +
              h(JSON.stringify(x.data)) +
              "</p>" +
              btn("restore" + i, "Restore") +
              "</div>",
          )
          .join(""),
    );
    items.forEach((x, i) => {
      d.querySelector("[data-db=restore" + i + "]").onclick = async () => {
        try {
          await api(base + "/trash/" + x.id, "POST", {});
          d.close();
          await render();
        } catch (err) {
          d.querySelector(".err").textContent = err.message;
        }
      };
    });
  }
  document.addEventListener("click", async (e) => {
    const k = e.target.closest("button[data-db]")?.dataset.db;
    const tools = {
      columns: schemaUI,
      query: queryUI,
      csv: exportCSV,
      import: importCSV,
      trash,
    };
    if (!Object.hasOwn(tools, k)) return;
    try {
      await tools[k](active);
    } catch (err) {
      popup("Unable to complete request", "<p>" + h(err.message) + "</p>");
    }
  });
  function inline(cell) {
    if (!cell || cell.querySelector("form")) return;
    if (document.querySelector(".sheetCell form"))
      return toast("Save or cancel the current cell first");
    const n = Number(cell.dataset.r),
      j = Number(cell.dataset.c),
      row = rows[n],
      c = item.columns[j],
      previous = row.data[c.name],
      url = path() + "/" + row.id;
    const original = cell.innerHTML;
    cell.innerHTML =
      "<form>" +
      field(c, j, previous) +
      '<button class="primary">Save</button><button type="button">Cancel</button><div class="err" role="alert"></div></form>';
    const f = cell.firstChild,
      input = f.querySelector("input,select,textarea");
    input.setAttribute("aria-label", c.name);
    input.focus();
    input.select?.();
    const cancel = () => {
      if (f.dataset.busy) return;
      cell.innerHTML = original;
      cell.focus();
    };
    f.querySelector("[type=button]").onclick = cancel;
    f.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        f.requestSubmit();
      }
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (f.dataset.busy) return;
      f.dataset.busy = "1";
      try {
        const value = parse(c, input.value);
        await api(url, "PATCH", { column: c.name, previous, value });
        if (!cell.isConnected) return;
        await render();
        document
          .querySelector('.sheetCell[data-r="' + n + '"][data-c="' + j + '"]')
          ?.focus();
        toast("Saved");
      } catch (err) {
        f.querySelector(".err").textContent = err.message;
      } finally {
        delete f.dataset.busy;
      }
    };
  }
  document.addEventListener("dblclick", (e) =>
    inline(e.target.closest(".sheetCell")),
  );
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (!t.matches(".sheetCell")) return;
    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      return inline(t);
    }
    const delta = {
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    }[e.key];
    if (delta) {
      e.preventDefault();
      document
        .querySelector(
          '.sheetCell[data-r="' +
            (+t.dataset.r + delta[0]) +
            '"][data-c="' +
            (+t.dataset.c + delta[1]) +
            '"]',
        )
        ?.focus();
    }
  });
})();
