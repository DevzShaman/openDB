// Server keys must stay on trusted servers. Mobile clients use user sessions.
const segment = (value) => {
  if (typeof value !== "string" || !value || value === "." || value === "..")
    throw Error("Expected an ID");
  return encodeURIComponent(value);
};
class Query {
  constructor(list, params = {}) {
    this.list = list;
    this.params = params;
  }
  with(options) {
    return new Query(this.list, { ...this.params, ...options });
  }
  search(q) {
    return this.with({ q });
  }
  select(fields) {
    return this.with({ select: fields.join(",") });
  }
  filter(field, op, value) {
    if (this.params.field)
      throw Error(
        "One field filter is supported. Use search() for additional text matching.",
      );
    return this.with({ field, op, value });
  }
  equal(field, value) {
    return this.filter(field, "eq", value);
  }
  lessThan(field, value) {
    return this.filter(field, "lt", value);
  }
  greaterThan(field, value) {
    return this.filter(field, "gt", value);
  }
  orderDesc(sort) {
    return this.with({ sort, dir: "desc" });
  }
  orderAsc(sort) {
    return this.with({ sort, dir: "asc" });
  }
  limit(limit) {
    return this.with({ limit });
  }
  offset(offset) {
    return this.with({ offset });
  }
  get() {
    return this.list(this.params);
  }
}
export class OpenDB {
  constructor(endpoint, token = "") {
    const url = new URL(endpoint);
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )
    )
      throw Error("Use HTTPS for remote OpenDB endpoints");
    this.endpoint = endpoint.replace(/\/$/, "");
    this.token = token;
  }
  async request(path, method = "GET", data) {
    const response = await fetch(this.endpoint + path, {
      method,
      redirect: "error",
      headers: {
        "X-OpenDB": "sdk",
        "Content-Type": "application/json",
        Authorization: "Bearer " + this.token,
      },
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw Object.assign(Error(result.error || "HTTP " + response.status), {
        status: response.status,
      });
    }
    return response.headers.get("content-type")?.includes("application/json")
      ? response.json()
      : response.arrayBuffer();
  }
  async login(email, password) {
    this.token = (
      await this.request("/login", "POST", { email, password })
    ).token;
    return this;
  }
  collection(kind, id) {
    const path = "/" + kind + "/" + segment(id) + "/items";
    const list = (options = 0) =>
      this.request(
        path +
          "?" +
          new URLSearchParams(
            typeof options === "object" ? options : { offset: options },
          ),
      );
    const create = (data) => this.request(path, "POST", data);
    const batch = (rows) => this.request(path + "/batch", "POST", rows);
    return Object.assign(new Query(list), {
      create,
      get: (key) =>
        key === undefined ? list() : this.request(path + "/" + segment(key)),
      update: (key, data) =>
        this.request(path + "/" + segment(key), "PUT", data),
      remove: (key) => this.request(path + "/" + segment(key), "DELETE"),
      async createMany(rows) {
        return batch(rows);
      },
    });
  }
  table(id) {
    return this.collection("tables", id);
  }
  database(id) {
    return {
      table: (tableId) =>
        this.collection("databases/" + segment(id) + "/tables", tableId),
    };
  }
  bucket(id) {
    const { update, createMany, ...files } = this.collection("buckets", id);
    return files;
  }
}

export { OpenDB as Lightbase };
