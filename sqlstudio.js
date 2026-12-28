"use strict";
// Interpret a compact SELECT grammar. User text never goes to the SQL driver.
const { list } = require("./database");
function parse(query, check) {
  check(
    typeof query === "string" && query.length > 0 && query.length <= 4096,
    "Enter a SELECT statement up to 4096 characters.",
  );
  const token =
    /\s+|[a-zA-Z_][a-zA-Z0-9_]*|"(?:[^"]|"")*"|'(?:[^']|'')*'|-?\d+(?:\.\d+)?|<=|>=|!=|<>|[=<>*,();]/gy;
  const tokens = [];
  while (token.lastIndex < query.length) {
    const pos = token.lastIndex,
      m = token.exec(query);
    check(m, "Unexpected character at " + (pos + 1));
    if (m[0].trim()) tokens.push(m[0]);
  }
  let n = 0;
  function take(word) {
    if (tokens[n]?.toUpperCase() === word) {
      n++;
      return true;
    }
    return false;
  }
  function expect(word) {
    check(take(word), "Expected " + word + " at token " + (n + 1));
  }
  function identifier() {
    const t = tokens[n++];
    check(
      t && /^[a-zA-Z_"]/.test(t),
      "Expected a name. Use double quotes around names with spaces.",
    );
    return t.startsWith('"') ? t.slice(1, -1).replaceAll('""', '"') : t;
  }
  expect("SELECT");
  const count = tokens[n]?.toUpperCase() === "COUNT" && tokens[n + 1] === "(";
  const columns = [],
    options = {};
  if (count) {
    for (const word of ["COUNT", "(", "*", ")"]) expect(word);
  } else if (!take("*")) {
    do {
      const key = identifier();
      check(
        /^[a-zA-Z][a-zA-Z0-9_]{0,49}$/.test(key) && !columns.includes(key),
        "Invalid or duplicate column",
      );
      columns.push(key);
    } while (take(","));
    options.select = columns.join(",");
  }
  expect("FROM");
  const table = identifier();
  if (!count && take("WHERE")) {
    options.field = identifier();
    check(options.field, "Empty filter name");
    const ops = {
        "=": "eq",
        "!=": "ne",
        "<>": "ne",
        ">=": "gte",
        "<=": "lte",
        ">": "gt",
        "<": "lt",
      },
      op = tokens[n++];
    check(Object.hasOwn(ops, op), "Use =, <>, !=, <, >, <= or >=");
    options.op = ops[op];
    const val = tokens[n++];
    check(
      val && (/^(-?\d+(\.\d+)?|true|false)$/i.test(val) || val.startsWith("'")),
      "Use a number, boolean or single-quoted string",
    );
    options.value = val.startsWith("'")
      ? val.slice(1, -1).replaceAll("''", "'")
      : val.toLowerCase();
  }
  if (!count && take("ORDER")) {
    expect("BY");
    options.sort = identifier();
    check(options.sort, "Empty sort name");
    options.dir = take("DESC") ? "desc" : "asc";
    if (options.dir === "asc") take("ASC");
  }
  if (!count && take("LIMIT")) {
    options.limit = tokens[n++];
    check(
      /^\d{1,3}$/.test(options.limit) &&
        +options.limit >= 1 &&
        +options.limit <= 100,
      "LIMIT must be between 1 and 100",
    );
    if (take("OFFSET")) {
      options.offset = tokens[n++];
      check(/^\d{1,9}$/.test(options.offset), "Invalid offset");
    }
  }
  take(";");
  check(
    n === tokens.length,
    "Unsupported clause or multiple statements. Run a single SELECT.",
  );
  return { count, columns, options, table };
}
module.exports = async function install(app, { sql, one, check, local }) {
  app.post("/admin/:p/sql/select", async (r, s) => {
    const { databaseId = "default", query } = r.body || {};
    check(
      typeof databaseId === "string" &&
        (databaseId === "default" || /^d[0-9a-f]{15}$/.test(databaseId)),
      "Invalid database",
    );
    const start = performance.now();
    const { table, options, count, columns } = parse(query, check);
    const resource = await one(
      "SELECT id,meta FROM lb_resources WHERE pid=? AND kind=? AND label=?",
      r.params.p,
      databaseId === "default" ? "tables" : databaseId,
      table,
    );
    check(resource, "Table not found in the selected database.", 404);
    const meta = JSON.parse(resource.meta);
    const rows = count
      ? [
          await one(
            "SELECT COUNT(*) AS total FROM lb_items WHERE rid=?",
            resource.id,
          ),
        ]
      : (
          await list(
            {
              meta,
              scope: [resource.id],
              where: "rid=?",
              params: { k: resource.id },
              query: options,
            },
            sql,
            local,
          )
        ).map((row) => row.data);
    s.json({
      columns: count
        ? ["total"]
        : columns.length
          ? columns
          : meta.columns.map((c) => c.name),
      rows,
      ms: Math.ceil(performance.now() - start),
    });
  });
};
