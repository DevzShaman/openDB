function metricsView() {
  return '<div class="bar"><h1>Observability</h1><div class="flex"><select id="range" aria-label="Reporting window"><option value="1">Last hour</option><option value="24">Last 24 hours</option><option value="168">Last 7 days</option></select><button id="pull">Refresh</button></div></div><p id="stamp">Loading API traffic...</p><section id="measure"></section><div class="bar"><h2>Request log</h2><label><input type="checkbox" id="errOnly"> Errors only</label></div><input id="routeFilter" placeholder="Filter by method, URL or status"><div id="requests"></div>';
}
function mountMetrics() {
  const target = $("#measure"),
    url = "/admin/" + p.id + "/metrics?hours=",
    range = $("#range"),
    stamp = $("#stamp");
  let events = [],
    seq = 0;
  function log() {
    const query = $("#routeFilter").value.trim().toLowerCase();
    const list = events.filter(
      (e) =>
        (!$("#errOnly").checked || e.status >= 400) &&
        (e.action + " " + e.status).toLowerCase().includes(query),
    );
    $("#requests").innerHTML =
      "<p>" +
      Math.min(100, list.length) +
      " of " +
      list.length +
      ' matches</p><div class="panel"><table><thead><tr><th>Time</th><th>Request</th><th>Status</th><th>Latency</th></tr></thead><tbody>' +
      list
        .slice(0, 100)
        .map(
          (e) =>
            "<tr><td>" +
            new Date(+e.created).toLocaleString() +
            "</td><td>" +
            esc(e.action) +
            '</td><td class="' +
            (e.status >= 400 ? "danger" : "") +
            '">' +
            e.status +
            "</td><td>" +
            e.duration +
            " ms</td></tr>",
        )
        .join("") +
      "</tbody></table></div>";
  }
  async function update() {
    if (!target.isConnected || document.hidden) return;
    const n = ++seq;
    try {
      const data = await api(url + range.value);
      if (!target.isConnected || n !== seq) return;
      events = data.events;
      const durations = events.map((x) => +x.duration).sort((a, b) => a - b);
      const quantile = (q) =>
        durations.length
          ? durations[Math.ceil(q * durations.length) - 1] + " ms"
          : "N/A";
      const errors = events.filter((x) => x.status >= 400);
      const bins = Array.from({ length: 12 }, () => ({
        ok: 0,
        bad: 0,
        slow: 0,
      }));
      const step = (data.until - data.since) / 12;
      for (const e of events) {
        const b =
          bins[Math.min(11, Math.floor((e.created - data.since) / step))];
        b[e.status >= 400 ? "bad" : "ok"]++;
        b.slow = Math.max(b.slow, e.duration);
      }
      const peak = Math.max(1, ...bins.map((b) => b.ok + b.bad));
      stamp.textContent =
        "API only / " +
        (data.truncated ? "Latest 5,000 requests / " : "") +
        "Updated " +
        new Date(data.until).toLocaleTimeString() +
        " / 30s refresh";
      target.innerHTML =
        '<div class="readings">' +
        [
          ["Requests", events.length],
          [
            "Error rate",
            events.length
              ? ((100 * errors.length) / events.length).toFixed(1) + "%"
              : "N/A",
          ],
          ["Median latency", quantile(0.5)],
          ["P95 latency", quantile(0.95)],
        ]
          .map(
            ([k, v]) => "<div><small>" + k + "</small><h2>" + v + "</h2></div>",
          )
          .join("") +
        '</div><div class="panel"><h2>Traffic by interval</h2><p>Blue / successful &nbsp; Coral / HTTP 4xx and 5xx</p><div class="histogram">' +
        bins
          .map((b, i) => {
            const start = new Date(data.since + i * step);
            return (
              '<div title="' +
              start.toLocaleString() +
              " / " +
              b.bad +
              " errors / max " +
              b.slow +
              ' ms"><strong>' +
              (b.ok + b.bad) +
              '</strong><svg viewBox="0 0 40 96"><rect x="6" width="28" fill="#ed816d" y="' +
              (96 - (94 * (b.ok + b.bad)) / peak) +
              '" height="' +
              (94 * b.bad) / peak +
              '"/><rect x="6" width="28" fill="#2563eb" y="' +
              (96 - (94 * b.ok) / peak) +
              '" height="' +
              (94 * b.ok) / peak +
              '"/></svg><small>' +
              (range.value === "168"
                ? start.toLocaleDateString(undefined, {
                    month: "numeric",
                    day: "numeric",
                  })
                : start.toTimeString().slice(0, 5)) +
              "</small></div>"
            );
          })
          .join("") +
        "</div></div>";
      log();
    } catch (err) {
      stamp.textContent = "Refresh failed / " + err.message;
    }
  }
  $("#routeFilter").oninput = log;
  $("#errOnly").onchange = log;
  range.onchange = update;
  $("#pull").onclick = update;
  update();
  studioTimer = setInterval(update, 30000);
}
function sheetCell(row, col, value) {
  return (
    '<td tabindex="0" class="sheetCell" data-r="' +
    row +
    '" data-c="' +
    col +
    '" title="Double-click or press Enter to edit">' +
    esc(typeof value === "object" ? JSON.stringify(value) : value) +
    "</td>"
  );
}

