(() => {
  let state;
  const $ = (name) => document.querySelector("#dev-" + name);
  const escape = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const languages = [
    "JavaScript",
    "TypeScript",
    "React",
    "React Native",
    "Flutter",
    "PHP",
    "Python",
    "cURL",
  ];
  function samples(url) {
    const js =
      'const response = await fetch("' +
      url +
      '", {\n  headers: {Authorization: "Bearer " + process.env.LIGHTBASE_KEY}\n});\nif (!response.ok) throw Error("HTTP " + response.status);\nconst rows = await response.json();';
    const mobile =
      'const response = await fetch("' +
      url +
      '", {\n  headers: {Authorization: "Bearer " + userSessionToken}\n});\nif (!response.ok) throw Error("HTTP " + response.status);\nconst rows = await response.json();';
    return [
      js,
      "// Server runtime\n" +
        js.replace(
          "const rows =",
          "const rows: Array<{id:string; data:unknown}> =",
        ),
      "// React server component\nexport default async function Rows() {\n" +
        js +
        "\nreturn <pre>{JSON.stringify(rows, null, 2)}</pre>;\n}",
      "// Personal tables only. Provide a signed-in user session.\n" + mobile,
      "// Personal tables only. Import package:http/http.dart as http.\nfinal response = await http.get(Uri.parse('" +
        url +
        "'),\n  headers: {'Authorization': 'Bearer $userSessionToken'});\nif (response.statusCode != 200) throw Exception(response.statusCode);\nfinal rows = jsonDecode(response.body); // dart:convert",
      "<?php\n$ch = curl_init('" +
        url +
        "');\ncurl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,\n  CURLOPT_HTTPHEADER=>['Authorization: Bearer '.getenv('LIGHTBASE_KEY')]]);\n$rows=json_decode(curl_exec($ch),true);\nif (curl_getinfo($ch,CURLINFO_HTTP_CODE)!==200) throw new Exception('Read failed');",
      'import requests, os\nresponse = requests.get("' +
        url +
        '",\n    headers={"Authorization": "Bearer " + os.environ["LIGHTBASE_KEY"]}, timeout=15)\nresponse.raise_for_status()\nrows = response.json()',
      'curl --fail-with-body -H "Authorization: Bearer $LIGHTBASE_KEY" "' +
        url +
        '"',
    ];
  }
  function example(t) {
    return Object.fromEntries(
      t.columns
        .filter((c) => !["auto", "autoincrement", "timestamp"].includes(c.type))
        .map((c) => [
          c.name,
          c.default ??
            c.options?.[0] ??
            {
              number: 1,
              integer: 1,
              decimal: 1,
              currency: 1,
              phone: "+15550101010",
              relation: "REPLACE_WITH_ROW_ID",
              file: "REPLACE_WITH_FILE_ID",
              point: [0, 0],
              boolean: true,
              email: "sample@example.org",
              date: "2026-01-01",
              datetime: "2026-01-01T12:00:00Z",
              array: [],
              json: {},
            }[c.type] ??
            "example",
        ]),
    );
  }
  function endpoint(t) {
    return (
      state.endpoint +
      "/databases/" +
      encodeURIComponent(t.databaseId) +
      "/tables/" +
      encodeURIComponent(t.id) +
      "/items"
    );
  }
  function docs(t) {
    const url = endpoint(t);
    return (
      "<h3>Rows</h3><code>" +
      escape(url) +
      "</code><p>Use a Bearer token and X-Lightbase: sdk. Send JSON for writes. PUT replaces a full row.</p><table><thead><tr><th>Column</th><th>Type</th><th>Required</th></tr></thead><tbody>" +
      t.columns
        .map(
          (c) =>
            "<tr><td>" +
            escape(c.name) +
            "</td><td>" +
            escape(c.type) +
            "</td><td>" +
            (c.required === false ? "Optional" : "Yes") +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table><p>GET lists rows. POST adds one. Append /{rowId} to get, replace or delete a row. Append /batch for POST with an array of up to 100 rows.</p>"
    );
  }
  window.developerView = (project, resources) => {
    const tables = resources
      .filter((t) => t.kind === "tables")
      .map((t) => ({
        id: t.id,
        label: t.label,
        databaseId: t.databaseId,
        database: resources.find(
          (d) => d.kind === "databases" && d.id === t.databaseId,
        )?.label,
        columns: t.columns,
        personal: t.personal,
      }));
    state = {
      project: project.label,
      endpoint: location.origin + "/v1/" + project.id,
      tables,
    };
    const t = tables[0];
    return (
      '<section id="dev-root"><div class="bar"><h1>Developer tools</h1><button data-dev="manifest">Download MCP schema</button></div><div class="panel"><h2>Project API</h2><code>' +
      escape(state.endpoint) +
      "</code><p>Server keys belong on a trusted backend. Mobile examples use an app user token from POST /login with email and password, and require personal rows. The MCP schema contains table definitions only.</p></div>" +
      (!t
        ? "<p>Create a table in Databases to generate documentation and run requests.</p>"
        : '<div class="panel"><label for="dev-table">Database / table</label><select id="dev-table">' +
          tables
            .map(
              (v, i) =>
                '<option value="' +
                i +
                '">' +
                escape(v.database + " / " + v.label) +
                "</option>",
            )
            .join("") +
          '</select><br><br><div id="dev-docs">' +
          docs(t) +
          "</div></div>" +
          '<div class="panel"><div class="bar"><h2>List rows</h2><button data-dev="copy">Copy code</button></div><label for="dev-lang">Example</label><select id="dev-lang">' +
          languages
            .map((lang, i) => '<option value="' + i + '">' + lang + "</option>")
            .join("") +
          '</select><pre id="dev-code">' +
          escape(samples(endpoint(t))[0]) +
          "</pre></div>" +
          '<div class="panel"><h2>API playground</h2><p>Requests use live project data. Credentials are used once and cleared on send.</p><label for="dev-auth">API key or user token</label><input id="dev-auth" type="password" autocomplete="off"><label for="dev-method">Action</label><select id="dev-method"><option value="GET">GET · List or read</option><option value="POST">POST · Create</option><option value="PUT">PUT · Replace</option><option value="DELETE">DELETE · Remove</option></select><div id="dev-query"><label for="dev-params">List parameters</label><input id="dev-params" value="limit=20&amp;offset=0"><p>Try q=coffee or field=price&amp;op=gt&amp;value=10&amp;sort=price&amp;dir=asc</p></div><div id="dev-one"><label for="dev-row">Row ID (optional for GET)</label><input id="dev-row"></div><div id="dev-payload" hidden><label for="dev-json">JSON body</label><textarea id="dev-json">' +
          escape(JSON.stringify(example(t), null, 2)) +
          '</textarea></div><br><button class="primary" data-dev="send">Send request</button><pre id="dev-result" aria-live="polite"></pre></div>') +
      "</section>"
    );
  };
  document.addEventListener("change", (e) => {
    if (!["dev-table", "dev-lang", "dev-method"].includes(e.target.id)) return;
    const t = state.tables[$("table").value],
      method = $("method").value;
    if (e.target.id === "dev-table") {
      $("row").value = "";
      $("auth").value = "";
      $("json").value = JSON.stringify(example(t), null, 2);
      $("docs").innerHTML = docs(t);
    }
    $("result").textContent = "";
    $("code").textContent = samples(endpoint(t))[$("lang").value];
    $("query").hidden = method !== "GET";
    $("one").hidden = method === "POST";
    $("payload").hidden = !["POST", "PUT"].includes(method);
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("#dev-root [data-dev]");
    if (!b) return;
    if (b.dataset.dev === "manifest") {
      const a = document.createElement("a");
      a.download = "lightbase-schema.json";
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(state, null, 2)], {
          type: "application/json",
        }),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      return;
    }
    if (b.dataset.dev === "copy") {
      try {
        await navigator.clipboard.writeText($("code").textContent);
        b.textContent = "Copied";
      } catch {
        b.textContent = "Select text to copy";
      }
      return;
    }
    const output = $("result");
    try {
      const t = state.tables[$("table").value],
        method = $("method").value,
        key = $("auth").value.trim(),
        row = method === "POST" ? "" : $("row").value.trim();
      if (!key) throw Error("Enter a token.");
      if (
        (row || ["PUT", "DELETE"].includes(method)) &&
        !/^[a-zA-Z0-9_-]+$/.test(row)
      )
        throw Error("Enter a valid row ID.");
      const url =
        endpoint(t) +
        (row
          ? "/" + row
          : method === "GET"
            ? "?" + new URLSearchParams($("params").value)
            : "");
      const body = ["POST", "PUT"].includes(method)
        ? JSON.stringify(JSON.parse($("json").value))
        : undefined;
      if (
        method !== "GET" &&
        !confirm(
          method +
            " live data in " +
            t.database +
            " / " +
            t.label +
            " " +
            row +
            "?",
        )
      )
        return;
      $("auth").value = "";
      b.disabled = true;
      output.textContent = "Sending…";
      const start = performance.now();
      const response = await fetch(url, {
        method,
        body,
        credentials: "omit",
        redirect: "error",
        headers: {
          "X-Lightbase": "playground",
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
      });
      const data = await response.json();
      if ($("result") === output && state.tables[$("table").value] === t)
        output.textContent =
          response.status +
          " · " +
          Math.round(performance.now() - start) +
          " ms\n" +
          JSON.stringify(data, null, 2);
    } catch (err) {
      output.textContent = err.message;
    } finally {
      b.disabled = false;
    }
  });
})();
