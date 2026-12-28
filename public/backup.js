(() => {
  const esc = (x) =>
    String(x)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const button = (name, text) =>
    '<button type="button" data-backup="' + name + '">' + text + "</button>";
  let current;
  window.backupView = (p, api, render) => {
    const base = "/admin/" + p.id + "/backup";
    current = { base, api, render };
    queueMicrotask(async () => {
      const pane = document.querySelector("#backup-list");
      if (!pane) return;
      try {
        const { templates, schedule, snapshots } = await api(base + "/list");
        if (!pane.isConnected) return;
        pane.innerHTML =
          '<h3>Automatic snapshots</h3><p>Daily while the server runs, with catch-up on startup. Copies share the project’s MySQL database and are removed with the project. Keep independent downloads too.</p><br><select id="retention">' +
          [0, 7, 14, 30]
            .map(
              (n) =>
                '<option value="' +
                n +
                '" ' +
                (n === (schedule?.keep_days || 0) ? "selected" : "") +
                ">" +
                (n ? "Daily · keep all snapshots for " + n + " days" : "Off") +
                "</option>",
            )
            .join("") +
          "</select><br><br>" +
          button("schedule", "Save schedule") +
          " " +
          button("save", "Take snapshot") +
          "<br><br>" +
          (schedule
            ? "<p>Next run after " +
              new Date(schedule.due).toLocaleString() +
              " " +
              esc(schedule.problem || "") +
              "</p>"
            : "") +
          snapshots
            .map(
              (x) =>
                '<p><a download href="' +
                base +
                "/saved/" +
                x.id +
                '">' +
                new Date(x.created).toLocaleString() +
                "</a> · " +
                Math.ceil(x.sz / 1024) +
                " KiB compressed</p>",
            )
            .join("");
        const sel = document.querySelector("#template-choice");
        for (const t of templates) sel.add(new Option(t, t));
      } catch (e) {
        pane.textContent = e.message;
      }
    });
    const dbs =
      typeof res === "undefined"
        ? []
        : res.filter((x) => x.kind === "databases");
    return (
      '<h1>Backups & templates</h1><br><div class="panel"><h3>Download a portable copy</h3><p>Includes schemas, data and project files. Excludes accounts, row ownership, sessions, settings and keys. Archives are unencrypted. Store them privately. Limit 16 MiB and 25,000 records.</p><br><div class="flex"><a href="' +
      base +
      '/export" download>Project JSON</a><a href="' +
      base +
      '/export?schema=1" download>Schema template</a></div><br><p>Individual databases · tables and rows</p><div class="flex">' +
      dbs
        .map(
          (x) =>
            '<a download href="' +
            base +
            "/export?db=" +
            encodeURIComponent(x.id) +
            '">' +
            esc(x.label) +
            "</a>",
        )
        .join("") +
      '</div></div><div class="panel" id="backup-list">Loading snapshots…</div><div class="panel"><h3>Restore a copy</h3><p>Preview a trusted archive. Restore creates a separate project with new IDs. Typed relationships are remapped. Plain text references stay unchanged.</p><br><input type="file" id="backup-file" accept=".json"><br><br>' +
      button("preview", "Preview restore") +
      '<p id="backup-preview"></p><div hidden id="restore-form"><label>New project name</label><input id="restore-name"><br><br>' +
      button("restore", "Restore as new project") +
      '</div></div><div class="panel"><h3>Clone or start from a template</h3><label>Source</label><select id="template-choice"><option value="">Current project · schema only</option><option value="copy">Current project · include rows and files</option></select><label>New project name</label><input id="clone-name"><br><br>' +
      button("clone", "Create project") +
      "</div>"
    );
  };
  document.addEventListener("change", (e) => {
    if (e.target.id === "backup-file") {
      document.querySelector("#restore-form").hidden = true;
      document.querySelector("#backup-preview").textContent = "";
    }
  });
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-backup]");
    if (!el || el.disabled) return;
    const { base, api, render } = current,
      act = el.dataset.backup;
    const val = (id) => document.querySelector("#" + id).value.trim();
    el.disabled = true;
    try {
      let result;
      if (act === "preview" || act === "restore") {
        const file = document.querySelector("#backup-file").files[0];
        if (!file || file.size > 16777216)
          throw Error("Choose a backup up to 16 MiB");
        const resp = await fetch(
          base +
            "/upload?" +
            (act === "preview"
              ? "preview=1"
              : "name=" + encodeURIComponent(val("restore-name"))),
          {
            method: "POST",
            headers: {
              "X-Lightbase": "console",
              "Content-Type": "application/octet-stream",
            },
            body: file,
          },
        );
        result = await resp.json();
        if (!resp.ok) throw Error(result.error);
        if (act === "preview") {
          document.querySelector("#backup-preview").textContent =
            result.resources +
            " resources · " +
            result.records +
            " rows and files";
          document.querySelector("#restore-form").hidden = false;
          return;
        }
      } else if (act === "clone") {
        const choice = val("template-choice");
        result = await api(base + "/clone", "POST", {
          name: val("clone-name"),
          schema: choice === "",
          template: choice === "copy" ? "" : choice,
        });
      } else
        result = await api(base + "/" + act, "POST", {
          days: Number(val("retention")),
        });
      if (result.id) location.hash = result.id;
      else {
        await render();
        toast("Backup settings and snapshots refreshed");
      }
    } catch (err) {
      toast(err.message);
    } finally {
      el.disabled = false;
    }
  });
})();
