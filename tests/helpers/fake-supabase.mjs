import { randomUUID } from "node:crypto";

/**
 * In-memory stand-in for the parts of Supabase the API routes use.
 * Never opens a connection, so route tests cannot reach a real project.
 */

const EMBEDS = {
  payroll_employees: { from: "payroll_employees", key: "employee_id" },
  payroll_runs: { from: "payroll_runs", key: "run_id" },
};

const clone = (value) => (value === undefined ? undefined : structuredClone(value));

function compare(a, b) {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a < b ? -1 : 1;
}

class Query {
  constructor(db, table) {
    this.db = db;
    this.table = table;
    this.action = "select";
    this.columns = "*";
    this.filters = [];
    this.orders = [];
    this.options = {};
    this.window = null;
    this.mode = "many";
  }

  rows() {
    if (!this.db.tables[this.table]) this.db.tables[this.table] = [];
    return this.db.tables[this.table];
  }

  select(columns = "*", options = {}) {
    this.columns = columns;
    this.wantsRows = true;
    if (this.action === "select") this.options = options;
    return this;
  }
  insert(payload) {
    this.action = "insert";
    this.payload = payload;
    return this;
  }
  update(payload) {
    this.action = "update";
    this.payload = payload;
    return this;
  }
  upsert(payload, options = {}) {
    this.action = "upsert";
    this.payload = payload;
    this.upsertOptions = options;
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }

  where(test) {
    this.filters.push(test);
    return this;
  }
  eq(column, value) {
    return this.where((row) => String(row[column] ?? "") === String(value ?? ""));
  }
  neq(column, value) {
    return this.where((row) => String(row[column] ?? "") !== String(value ?? ""));
  }
  in(column, values) {
    const set = new Set((values || []).map(String));
    return this.where((row) => set.has(String(row[column] ?? "")));
  }
  is(column, value) {
    return this.where((row) => (value === null ? row[column] == null : row[column] === value));
  }
  gte(column, value) {
    return this.where((row) => row[column] != null && compare(String(row[column]), String(value)) >= 0);
  }
  lte(column, value) {
    return this.where((row) => row[column] != null && compare(String(row[column]), String(value)) <= 0);
  }
  gt(column, value) {
    return this.where((row) => row[column] != null && compare(String(row[column]), String(value)) > 0);
  }
  lt(column, value) {
    return this.where((row) => row[column] != null && compare(String(row[column]), String(value)) < 0);
  }
  match(values) {
    for (const [column, value] of Object.entries(values || {})) this.eq(column, value);
    return this;
  }
  not() {
    return this;
  }
  or() {
    return this;
  }
  ilike() {
    return this;
  }
  like() {
    return this;
  }
  contains() {
    return this;
  }
  overlaps() {
    return this;
  }
  filter() {
    return this;
  }
  textSearch() {
    return this;
  }
  abortSignal() {
    return this;
  }
  returns() {
    return this;
  }
  order(column, { ascending = true } = {}) {
    this.orders.push({ column, ascending });
    return this;
  }
  range(from, to) {
    this.window = [from, to];
    return this;
  }
  limit(count) {
    this.window = [0, count - 1];
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }

  embed(row) {
    const out = clone(row);
    for (const [name, relation] of Object.entries(EMBEDS)) {
      if (!String(this.columns).includes(`${name}(`)) continue;
      const target = (this.db.tables[relation.from] || []).find(
        (candidate) => candidate.id === row[relation.key],
      );
      out[name] = target ? clone(target) : null;
    }
    return out;
  }

  run() {
    this.db.log.push({ table: this.table, action: this.action });
    const failure = this.db.failures.get(this.table);
    if (failure) return { data: null, error: { message: failure }, count: null };

    const rows = this.rows();
    const matches = (row) => this.filters.every((test) => test(row));
    let result = [];

    if (this.action === "insert" || this.action === "upsert") {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const conflictKeys = String(this.upsertOptions?.onConflict || "id")
        .split(",")
        .map((key) => key.trim());
      for (const item of list) {
        const existing =
          this.action === "upsert"
            ? rows.find((row) => conflictKeys.every((key) => String(row[key]) === String(item[key])))
            : null;
        if (existing) {
          Object.assign(existing, clone(item));
          result.push(existing);
        } else {
          const created = { id: randomUUID(), ...(this.db.defaults[this.table] || {}), ...clone(item) };
          rows.push(created);
          result.push(created);
        }
      }
    } else if (this.action === "update") {
      result = rows.filter(matches);
      for (const row of result) Object.assign(row, clone(this.payload));
    } else if (this.action === "delete") {
      result = rows.filter(matches);
      this.db.tables[this.table] = rows.filter((row) => !matches(row));
    } else {
      result = rows.filter(matches);
    }

    const count = result.length;
    for (const { column, ascending } of [...this.orders].reverse()) {
      result = [...result].sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1));
    }
    if (this.window) result = result.slice(this.window[0], this.window[1] + 1);

    const data = result.map((row) => this.embed(row));
    if (this.mode === "single") {
      return data.length === 1
        ? { data: data[0], error: null, count }
        : { data: null, error: { message: "Expected one row", code: "PGRST116" }, count };
    }
    if (this.mode === "maybe") {
      return data.length > 1
        ? { data: null, error: { message: "Multiple rows", code: "PGRST116" }, count }
        : { data: data[0] || null, error: null, count };
    }
    if (this.options?.head) return { data: null, error: null, count };
    return { data, error: null, count };
  }

  then(resolve, reject) {
    return Promise.resolve()
      .then(() => this.run())
      .then(resolve, reject);
  }
}

export function createFakeSupabase() {
  const users = new Map();
  const sessions = new Map();

  const db = {
    tables: {},
    defaults: {
      payroll_employees: { status: "active", pay_type: "hourly", metadata: {} },
      payroll_runs: { totals: {} },
      payroll_run_items: { pto_hours: 0, sick_hours: 0 },
      payroll_time_entries: { pay_run_item_id: null, notes: "" },
    },
    failures: new Map(),
    log: [],
    users,
    sessions,
    reset() {
      db.tables = {};
      db.failures.clear();
      db.log.length = 0;
      users.clear();
      sessions.clear();
    },
  };

  const isBanned = (user) =>
    Boolean(user?.banned_until) && new Date(user.banned_until).getTime() > Date.now();
  const publicUser = (user) => {
    if (!user) return null;
    const { password: _password, ...rest } = user;
    return clone(rest);
  };
  const dropSessions = (userId) => {
    for (const [token, id] of sessions) if (id === userId) sessions.delete(token);
  };

  const admin = {
    async getUserById(id) {
      if (db.failures.has("auth")) return { data: { user: null }, error: { message: "auth down" } };
      const user = users.get(id);
      return user
        ? { data: { user: publicUser(user) }, error: null }
        : { data: { user: null }, error: { message: "User not found", status: 404 } };
    },
    async listUsers() {
      return { data: { users: [...users.values()].map(publicUser) }, error: null };
    },
    async createUser(payload) {
      const id = payload.id || randomUUID();
      const user = {
        id,
        email: payload.email,
        password: payload.password,
        app_metadata: clone(payload.app_metadata) || {},
        user_metadata: clone(payload.user_metadata) || {},
        email_confirmed_at: payload.email_confirm ? new Date().toISOString() : null,
        banned_until: null,
      };
      users.set(id, user);
      return { data: { user: publicUser(user) }, error: null };
    },
    async updateUserById(id, patch) {
      if (db.failures.has("auth")) return { data: { user: null }, error: { message: "auth down" } };
      const user = users.get(id);
      if (!user) return { data: { user: null }, error: { message: "User not found", status: 404 } };
      if (patch.app_metadata) user.app_metadata = { ...user.app_metadata, ...clone(patch.app_metadata) };
      if (patch.user_metadata) user.user_metadata = { ...user.user_metadata, ...clone(patch.user_metadata) };
      if (patch.email) user.email = patch.email;
      if (patch.ban_duration) {
        user.banned_until =
          patch.ban_duration === "none" ? null : new Date(Date.now() + 100 * 365 * 864e5).toISOString();
      }
      if (patch.password) {
        user.password = patch.password;
        dropSessions(id);
      }
      return { data: { user: publicUser(user) }, error: null };
    },
    async deleteUser(id) {
      users.delete(id);
      dropSessions(id);
      return { data: {}, error: null };
    },
  };

  const auth = {
    admin,
    async signInWithPassword({ email, password }) {
      const user = [...users.values()].find((candidate) => candidate.email === email);
      if (!user || user.password !== password || isBanned(user)) {
        return { data: { user: null, session: null }, error: { message: "Invalid login credentials" } };
      }
      const token = `access-${randomUUID()}`;
      sessions.set(token, user.id);
      return {
        data: {
          user: publicUser(user),
          session: { access_token: token, refresh_token: `refresh-${token}` },
        },
        error: null,
      };
    },
    async setSession({ access_token: token }) {
      return sessions.has(token)
        ? { data: { session: { access_token: token } }, error: null }
        : { data: { session: null }, error: { message: "Session not found" } };
    },
    async getUser(token) {
      const user = users.get(sessions.get(token));
      if (!user || isBanned(user)) {
        return { data: { user: null }, error: { message: "Session not found", status: 403 } };
      }
      return { data: { user: publicUser(user) }, error: null };
    },
    async signOut() {
      return { error: null };
    },
  };

  db.client = {
    from: (table) => new Query(db, table),
    rpc: async () => ({ data: null, error: null }),
    auth,
    storage: {
      from: () => ({
        createSignedUrl: async () => ({ data: null, error: { message: "no storage" } }),
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
        upload: async () => ({ data: null, error: { message: "no storage" } }),
        list: async () => ({ data: [], error: null }),
      }),
    },
  };

  return db;
}
