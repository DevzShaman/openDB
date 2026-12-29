(() => {
  const h = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const open = (id) => '<button data-act="db:' + h(id) + '">Open</button>';
  function compare(left, right, tables) {
    const schema = (db) =>
      new Map(
        tables.filter((t) => t.databaseId === db).map((t) => [t.label, t]),
      );
    const a = schema(left),
      b = schema(right);
    const normal = (cols, db) =>
      new Map(
        cols.map((c) => {
          const { name, required = true, target, ...rest } = c;
          const linked = tables.find((x) => x.id === target);
          const ref = linked?.databaseId === db ? linked.label : target;
          return [name, JSON.stringify({ required, ref, ...rest })];
        }),
      );
    const diff = [];
    for (const name of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(name),
        y = b.get(name);
      if (!x || !y) {
        diff.push([name, x ? "Only in source" : "Only in branch"]);
        continue;
      }
      if (!!x.personal !== !!y.personal)
        diff.push([name, "Row access changed"]);
      const before = normal(x.columns, left),
        after = normal(y.columns, right);
      for (const col of new Set([...before.keys(), ...after.keys()])) {
        if (before.get(col) !== after.get(col))
          diff.push([
            name + "." + col,
            !before.has(col)
              ? "Added in branch"
              : !after.has(col)
                ? "Missing from branch"
                : "Column definition changed",
          ]);
      }
    }
    return diff.length
      ? "<table><thead><tr><th>Schema</th><th>Compared with source</th></tr></thead><tbody>" +
          diff
            .map(
              ([key, value]) =>
                "<tr><td>" + h(key) + "</td><td>" + value + "</td></tr>",
            )
            .join("") +
          "</tbody></table>"
      : "<p>Matching schema / Row values are excluded from this comparison.</p>";
  }
  window.branchView = (p, res, api, render) => {
    const dbs = res.filter((x) => x.kind === "databases"),
      tables = res.filter((x) => x.kind === "tables");
    const branches = dbs.filter((x) => x.branchOf);
    queueMicrotask(() => {
      const form = document.querySelector("#branch-create");
      if (!form) return;
      const msg = form.querySelector("[role=status]");
      form.onsubmit = async (e) => {
        e.preventDefault();
        const button = form.querySelector("button");
        if (button.disabled) return;
        const { source, name, include } = Object.fromEntries(
          new FormData(form),
        );
        button.disabled = true;
        msg.textContent = "Creating independent copy...";
        try {
          await api("/admin/" + p.id + "/branches/create", "POST", {
            source,
            name,
            schemaOnly: !include,
          });
          if (form.isConnected) await render();
        } catch (error) {
          msg.textContent = error.message;
          button.disabled = false;
        }
      };
    });
    return (
      '<div class="bar"><h1>Database branches</h1></div><div class="panel"><h2>New branch</h2><p>Copy tables into a new database in this project. Changes stay separate. Project-wide API keys still apply.</p><form id="branch-create"><label>Source database<select name="source">' +
      dbs
        .map(
          (d) => '<option value="' + h(d.id) + '">' + h(d.label) + "</option>",
        )
        .join("") +
      '</select></label><label>Branch name<input name="name" placeholder="Staging" required maxlength="80"></label><label><input type="checkbox" name="include"> Include rows</label><p>New IDs are assigned. Internal relationships follow copied rows. Text references stay unchanged. Row ownership is cleared. Cross-database and file links require a full project clone in Backups.</p><br><button class="primary">Create branch</button><p role="status"></p></form></div>' +
      (branches.length
        ? branches
            .map((b) => {
              const parent = dbs.find((x) => x.id === b.branchOf),
                list = tables.filter((x) => x.databaseId === b.id);
              return (
                '<div class="panel"><div class="bar"><div><h2>' +
                h(b.label) +
                "</h2><p>From " +
                h(parent?.label || "removed database") +
                " / " +
                new Date(Number(b.created)).toLocaleDateString() +
                " / " +
                (b.schemaOnly ? "Schema only" : "With data") +
                "</p></div>" +
                open(b.id) +
                "</div><br><p>" +
                list.length +
                " tables / " +
                list.reduce((n, x) => n + Number(x.total), 0) +
                " rows</p>" +
                (parent
                  ? "<details><summary>Compare schemas</summary>" +
                    compare(parent.id, b.id, tables) +
                    "</details>"
                  : "") +
                "</div>"
              );
            })
            .join("")
        : '<div class="empty"><h2>No branches yet</h2><p>Start with a schema copy to test changes without modifying production.</p></div>')
    );
  };
})();
