function securityView() {
  const box = (key, title, active, enabled = true) =>
    `<label><input type="checkbox" name="${key}" ${active ? "checked" : ""} ${enabled ? "" : "disabled"}> ${title}</label>`;
  const c = operations.config;
  return `<div class="bar"><h1>Security & access</h1></div><div class="panel"><h2>Project access</h2><p>These settings affect app accounts only. The console remains owner-only.</p>
<form id="opsForm">
${box("signup", "Allow app registration", c.signup)}
${box("otp", "Email codes and password recovery" + (operations.otp ? "" : " / Configure SMTP first"), c.otp, operations.otp)}
${box("google", "Google sign-in for existing app users" + (operations.google ? "" : " / Configure Google client ID first"), c.google, operations.google)}
<label>API requests per minute across this project</label><input name="rpm" type="number" min="1" max="100000" required value="${c.rpm || 600}">
<label>Allowed browser origins / comma-separated HTTPS URLs</label><input name="origins" value="${esc((c.origins || []).join(", "))}" placeholder="https://shop.example.com">
<label>Signed webhook for item changes / destinations configured on server</label><select name="hook"><option value="-1">Disabled</option>${operations.hooks.map((x, i) => '<option value="' + i + '" ' + (operations.selected === i ? "selected" : "") + ">" + esc(x) + "</option>").join("")}</select><br><br><button class="primary">Save settings</button></form></div>
<div class="panel"><h2>Active sessions</h2><p>Owner authenticator ${operations.totp ? "enabled" : "off / configure OWNER_TOTP_SECRET in Hostinger"}</p>
<table><thead><tr><th>Account</th><th>Started</th><th>Expires</th><th></th></tr></thead><tbody>${operations.sessions.map((x) => "<tr><td>" + esc(x.label || "Console owner") + "</td><td>" + new Date(+x.created).toLocaleString() + "</td><td>" + new Date(+x.expires).toLocaleString() + "</td><td>" + btn("session:" + x.id, "Revoke", "log-out") + "</td></tr>").join("")}</tbody></table></div>`;
}
function stats(full = false) {
  const days = Array.from(
    { length: 7 },
    (_, i) => Math.floor(Date.now() / 86400000) - 6 + i,
  );
  const get = (d) =>
    operations.series.find((x) => Number(x.day) === d) || {
      hits: 0,
      errors: 0,
    };
  const max = Math.max(1, ...days.map((d) => +get(d).hits));
  return `<div class="panel"><div class="bar"><h2>API requests</h2><small>Last 7 days / UTC</small></div><h1>${days.reduce((n, d) => n + Number(get(d).hits), 0)}</h1><div class="chart">${days.map((d) => "<div><strong>" + get(d).hits + '</strong><meter min="0" max="' + max + '" value="' + get(d).hits + '"></meter><small>' + new Date(d * 86400000).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }) + " / " + get(d).errors + " errors</small></div>").join("")}</div></div><div class="panel"><div class="bar"><h2>Recent activity</h2>${full ? btn("refresh", "Refresh", "refresh-cw") : btn("nav:activity", "View activity", "arrow-right")}</div><table><thead><tr><th>Time</th><th>Request</th><th>Status</th><th>Duration</th></tr></thead><tbody>${operations.events
    .slice(0, full ? 60 : 5)
    .map(
      (x) =>
        "<tr><td>" +
        new Date(+x.created).toLocaleString() +
        "</td><td>" +
        esc(x.action) +
        "</td><td>" +
        x.status +
        "</td><td>" +
        x.duration +
        " ms</td></tr>",
    )
    .join("")}</tbody></table></div>`;
}
function keyFields() {
  return (
    '<label>Access scope</label><select name="target"><option value="">Entire project</option>' +
    res
      .filter((x) => ["databases", "tables", "buckets"].includes(x.kind))
      .map(
        (x) =>
          '<option value="' +
          x.id +
          '">' +
          esc(
            x.kind +
              " / " +
              (x.databaseId
                ? res.find((y) => y.id === x.databaseId)?.label + " / "
                : "") +
              x.label,
          ) +
          "</option>",
      )
      .join("") +
    '</select><label>Expires after days / 0 for no expiry</label><input type="number" name="days" min="0" max="3650" value="0"><label><input type="checkbox" name="write"> Allow writes and deletes</label>'
  );
}
function manageUser(v) {
  const x = res.find((x) => x.id === v);
  dialog(
    "Manage app user",
    "<p>" +
      esc(x.label) +
      '</p><label>Role / profile label</label><input name="role" value="' +
      esc(x.role) +
      '"><label>Profile</label><textarea name="profile">' +
      esc(x.profile) +
      '</textarea><label>New password / optional</label><input type="password" name="password" autocomplete="new-password"><label><input type="checkbox" name="blocked" ' +
      (x.blocked ? "checked" : "") +
      "> Block and revoke access</label>",
    "Save",
    (b) => api("/admin/" + p.id + "/users/" + v, "PUT", b),
  );
}
function fileTools() {
  return (
    '<div class="panel"><div class="bar"><h3>' +
    esc(item.label) +
    " / " +
    (item.public ? "Public links" : "Private") +
    "</h3>" +
    btn(
      "visibility",
      item.public ? "Make private" : "Enable public links",
      "lock",
    ) +
    '</div><div id="dropFiles">Drop files here or choose Upload file / ' +
    operations.maxBytes / 1048576 +
    " MiB per file</div></div>"
  );
}
async function uploadFiles(files, folder) {
  for (const file of files) {
    if (file.size > operations.maxBytes)
      throw Error("File exceeds upload limit");
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    await api(path(), "POST", {
      name: file.name,
      base64: url.split(",")[1],
      folder,
    });
  }
}
function attachTools() {
  if ($("#opsForm"))
    $("#opsForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api(
          "/admin/" + p.id + "/operations",
          "PUT",
          Object.fromEntries(new FormData(e.target)),
        );
        await render();
        toast("Settings saved");
      } catch (err) {
        toast(err.message);
      }
    };
  if ($("#dropFiles")) {
    $("#dropFiles").ondragover = (e) => e.preventDefault();
    $("#dropFiles").ondrop = async (e) => {
      e.preventDefault();
      try {
        await uploadFiles(e.dataTransfer.files, "Root");
      } catch (err) {
        toast(err.message);
      } finally {
        await render();
      }
    };
  }
  if ($("#projectSwitch"))
    $("#projectSwitch").onchange = (e) => go("#" + e.target.value);
}
function finder() {
  modal.innerHTML =
    '<div class="bar"><h2>Search workspace</h2>' +
    btn("close", "Close", "x") +
    '</div><input id="lookup" placeholder="Search projects and resources"><div id="matches"></div>';
  modal.showModal();
  const list = [
    ...projects.map((x) => ["Project", x.label, "project:" + x.id]),
    ...res
      .filter((x) => ["databases", "tables", "buckets"].includes(x.kind))
      .map((x) => [
        x.kind,
        x.label,
        "jump:" +
          (x.databaseId
            ? "databases/" + x.databaseId + "/" + x.id
            : x.kind + "/" + x.id),
      ]),
  ];
  $("#lookup").oninput = (e) =>
    ($("#matches").innerHTML = list
      .filter((x) => x[1].toLowerCase().includes(e.target.value.toLowerCase()))
      .slice(0, 12)
      .map(
        (x) =>
          "<div>" +
          btn(x[2], esc(x[0] + " / " + x[1]), "arrow-right") +
          "</div>",
      )
      .join(""));
  $("#lookup").focus();
  $("#lookup").dispatchEvent(new Event("input"));
}
document.addEventListener("keydown", (e) => {
  if (
    owner &&
    !modal.open &&
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "k"
  ) {
    e.preventDefault();
    finder();
  }
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "opsForm") e.preventDefault();
});
