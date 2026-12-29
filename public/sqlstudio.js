(() => {
  const escape = (x) =>
    String(x)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const quote = (x) => '"' + x.replaceAll('"', '""') + '"';
  window.sqlView = (p, res, api) => {
    const tables = res.filter((x) => x.kind === "tables"),
      databases = res.filter((x) => x.kind === "databases");
    const base = "/admin/" + p.id + "/sql/select";
    const html =
      '<section id="sqlStudio"><div class="bar"><div><h1>SQL editor</h1><p>Read-only queries within this project</p></div><button type="button" data-act="nav:databases">Databases</button></div><div class="panel"><div class="grid"><div><label for="sqlDB">Database</label><select id="sqlDB">' +
      databases
        .map(
          (d) =>
            '<option value="' +
            escape(d.id) +
            '">' +
            escape(d.label) +
            "</option>",
        )
        .join("") +
      '</select></div><div><label for="sqlTable">Table</label><select id="sqlTable"></select></div></div><br><p id="sqlSchema"></p><label for="sqlText">Query</label><textarea id="sqlText" rows="7" spellcheck="false"></textarea><div class="bar"><div class="flex"><button id="sqlSample">Select rows</button><button id="sqlTotal">Count rows</button></div><button id="sqlRun" class="primary">Run query / Ctrl + Enter</button></div><details><summary>Supported SQL</summary><p>SELECT * or a comma-separated column list FROM one table. Optionally add one WHERE comparison, ORDER BY and LIMIT 1-100 OFFSET n. COUNT(*) works on the whole table. Joins, writes and multiple statements are disabled.</p><pre>SELECT "title", "price" FROM "Products"\nWHERE "price" &gt; 10\nORDER BY "price" DESC LIMIT 50;</pre><p>Use double quotes around names and single quotes around string values. Names are case-sensitive.</p></details></div><div class="panel" id="sqlResult" aria-live="polite">Run a query to view results.</div></section>';
    queueMicrotask(() => {
      const root = document.getElementById("sqlStudio");
      if (!root) return;
      const el = (id) => root.querySelector("#sql" + id);
      const db = el("DB"),
        table = el("Table"),
        text = el("Text"),
        result = el("Result"),
        button = el("Run");
      const current = () => tables.find((x) => x.id === table.value);
      let revision = 0;
      function example(count = false) {
        const t = current();
        text.value = t
          ? "SELECT " +
            (count ? "COUNT(*)" : "*") +
            " FROM " +
            quote(t.label) +
            (count ? "" : "\nLIMIT 100") +
            ";"
          : "";
      }
      table.onchange = () => {
        revision++;
        const t = current();
        el("Schema").textContent = t
          ? t.columns.map((c) => c.name + " / " + c.type).join("   /   ")
          : "Create a table in this database first.";
        example();
        result.textContent = "Run a query to view results.";
      };
      db.onchange = () => {
        const ts = tables.filter((x) => x.databaseId === db.value);
        table.innerHTML = ts
          .map(
            (x) =>
              '<option value="' +
              escape(x.id) +
              '">' +
              escape(x.label) +
              "</option>",
          )
          .join("");
        table.onchange();
        for (const x of [button, el("Sample"), el("Total"), text, table])
          x.disabled = !ts.length;
      };
      if (tables.length) db.value = tables[0].databaseId;
      db.onchange();
      el("Sample").onclick = () => example();
      el("Total").onclick = () => example(true);
      text.onkeydown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          button.click();
        }
      };
      button.onclick = async () => {
        const run = ++revision;
        button.disabled = true;
        db.disabled = table.disabled = true;
        result.textContent = "Running...";
        try {
          const { columns, rows, ms } = await api(base, "POST", {
            databaseId: db.value,
            query: text.value,
          });
          if (run !== revision || !root.isConnected) return;
          result.innerHTML =
            '<div class="bar"><h3>Results</h3><small>' +
            rows.length +
            " rows / " +
            ms +
            " ms</small></div><table><thead><tr>" +
            columns.map((k) => "<th>" + escape(k) + "</th>").join("") +
            "</tr></thead><tbody>" +
            rows
              .map(
                (row) =>
                  "<tr>" +
                  columns
                    .map(
                      (k) =>
                        "<td>" +
                        escape(
                          typeof row[k] === "string"
                            ? row[k]
                            : JSON.stringify(row[k] ?? null),
                        ) +
                        "</td>",
                    )
                    .join("") +
                  "</tr>",
              )
              .join("") +
            "</tbody></table>";
        } catch (e) {
          result.textContent = e.message;
        } finally {
          button.disabled = db.disabled = table.disabled = false;
        }
      };
    });
    return html;
  };
})();
