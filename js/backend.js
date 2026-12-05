/*
 * Neon backend for House Expenses – no external SDK, plain fetch().
 *  - Login:  Neon Auth (Managed Better Auth) REST endpoints, email + password with a 6-digit emailed code.
 *  - Data:   Neon Data API (PostgREST) with the user's JWT; small query builder with the same
 *            style as before: sb.from('expenses').select('*').eq('sheet_name', 'Oct_2026') ...
 *  - Files:  receipts and the Excel template live in the private `files` table (base64).
 * Defines window.sb (classic script, loaded before app.js).
 */
(function () {
  const cfg = window.APP_CONFIG;
  const AUTH = cfg.NEON_AUTH_URL.replace(/\/$/, '');
  const REST = cfg.NEON_DATA_API_URL.replace(/\/$/, '');

  /* ---------------- auth ---------------- */
  let jwt = null;
  let jwtExp = 0;

  function decodeExp(token) {
    try {
      const p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return (p.exp || 0) * 1000;
    } catch (_) { return 0; }
  }
  function keepJwt(res) {
    const t = res.headers.get('set-auth-jwt');
    if (t) { jwt = t; jwtExp = decodeExp(t); }
  }

  async function authFetch(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(AUTH + path, {
        method,
        credentials: 'include',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      return { data: null, error: { message: 'Could not reach the login service. Check your internet connection.', status: 0 } };
    }
    keepJwt(res);
    let json = null;
    try { json = await res.json(); } catch (_) { /* empty body */ }
    if (!res.ok) {
      return { data: null, error: { message: (json && (json.message || json.error)) || `Error ${res.status}`, code: json && json.code, status: res.status } };
    }
    return { data: json, error: null };
  }

  async function getSession() {
    const r = await authFetch('/get-session');
    if (r.error) return r;
    if (!r.data || !r.data.user) { jwt = null; return { data: null, error: null }; }
    return { data: r.data, error: null };
  }

  async function getToken() {
    if (jwt && jwtExp - Date.now() > 60000) return jwt;
    const s = await getSession();
    if (!s.data) return null;
    if (jwt && jwtExp - Date.now() > 60000) return jwt;
    const t = await authFetch('/token');
    if (t.data && t.data.token) { jwt = t.data.token; jwtExp = decodeExp(jwt); return jwt; }
    return null;
  }

  const auth = {
    signUp: { email: (b) => authFetch('/sign-up/email', { method: 'POST', body: b }) },
    signIn: { email: (b) => authFetch('/sign-in/email', { method: 'POST', body: b }) },
    signOut: async () => { const r = await authFetch('/sign-out', { method: 'POST', body: {} }); jwt = null; return r; },
    getSession,
    emailOtp: {
      verifyEmail: (b) => authFetch('/email-otp/verify-email', { method: 'POST', body: b }),
      sendVerificationOtp: (b) => authFetch('/email-otp/send-verification-otp', { method: 'POST', body: b }),
      resetPassword: (b) => authFetch('/email-otp/reset-password', { method: 'POST', body: b }),
    },
  };

  /* ---------------- data (PostgREST) ---------------- */
  async function rest(path, { method = 'GET', body, prefer } = {}) {
    const token = await getToken();
    if (!token) return { data: null, error: { message: 'Please sign in again.' } };
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    let res;
    try {
      res = await fetch(REST + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      return { data: null, error: { message: 'Could not reach the database. Check your internet connection.' } };
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) { json = text; }
    if (!res.ok) return { data: null, error: { message: (json && json.message) || `Database error ${res.status}`, code: json && json.code, status: res.status } };
    return { data: json, error: null };
  }

  const quote = (v) => (v === null ? 'null' : `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

  function from(table) {
    const params = [];
    let method = 'GET';
    let body;
    let prefer;
    let single = false;
    let selectCols = null;
    const q = {
      select(cols = '*') { selectCols = cols; return q; },
      insert(rows) { method = 'POST'; body = rows; prefer = 'return=minimal'; return q; },
      upsert(rows, opts = {}) {
        method = 'POST'; body = rows; prefer = 'resolution=merge-duplicates,return=minimal';
        if (opts.onConflict) params.push('on_conflict=' + encodeURIComponent(opts.onConflict));
        return q;
      },
      update(values) { method = 'PATCH'; body = values; prefer = 'return=minimal'; return q; },
      delete() { method = 'DELETE'; prefer = 'return=minimal'; return q; },
      eq(col, v) { params.push(`${col}=eq.${encodeURIComponent(v)}`); return q; },
      neq(col, v) { params.push(`${col}=neq.${encodeURIComponent(v)}`); return q; },
      is(col, v) { params.push(`${col}=is.${v === null ? 'null' : v}`); return q; },
      in(col, arr) { params.push(`${col}=in.(${encodeURIComponent(arr.map(quote).join(','))})`); return q; },
      like(col, pattern) { params.push(`${col}=like.${encodeURIComponent(pattern.replace(/%/g, '*'))}`); return q; },
      order(col, opts = {}) {
        const dir = opts.ascending === false ? 'desc' : 'asc';
        const i = params.findIndex((p) => p.startsWith('order='));
        if (i >= 0) params[i] += `,${col}.${dir}`; else params.push(`order=${col}.${dir}`);
        return q;
      },
      limit(n) { params.push('limit=' + n); return q; },
      maybeSingle() { single = true; return q; },
      then(resolve, reject) {
        const all = params.slice();
        if (method === 'GET') all.unshift('select=' + encodeURIComponent(selectCols || '*'));
        const path = '/' + table + (all.length ? '?' + all.join('&') : '');
        return rest(path, { method, body, prefer })
          .then((r) => {
            if (!r.error && single) r.data = Array.isArray(r.data) ? r.data[0] || null : r.data;
            if (!r.error && method !== 'GET') r.data = null;
            return r;
          })
          .then(resolve, reject);
      },
    };
    return q;
  }

  const rpc = (fn, args) => rest('/rpc/' + fn, { method: 'POST', body: args || {} });

  /* ---------------- files ---------------- */
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
  function base64ToBlob(b64, type) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: type || 'application/octet-stream' });
  }
  function bucket(name) {
    const full = (p) => `${name}/${p}`;
    return {
      async upload(path, file, opts = {}) {
        const row = {
          path: full(path),
          content_type: opts.contentType || file.type || 'application/octet-stream',
          size_bytes: file.size,
          data_b64: await blobToBase64(file),
        };
        const { error } = await (opts.upsert ? from('files').upsert(row, { onConflict: 'path' }) : from('files').insert(row));
        return { data: error ? null : { path }, error };
      },
      async download(path) {
        const { data, error } = await from('files').select('content_type,data_b64').eq('path', full(path)).maybeSingle();
        if (error) return { data: null, error };
        if (!data) return { data: null, error: { message: 'File not found' } };
        return { data: base64ToBlob(data.data_b64, data.content_type), error: null };
      },
      async list(prefix = '', opts = {}) {
        const like = full(prefix ? prefix.replace(/\/?$/, '/') : '') + (opts.search ? `%${opts.search}%` : '%');
        const { data, error } = await from('files').select('path,size_bytes,created_at,updated_at').like('path', like);
        return {
          data: (data || []).map((f) => ({ name: f.path.slice(name.length + 1), size: f.size_bytes, created_at: f.created_at, updated_at: f.updated_at })),
          error,
        };
      },
      async createSignedUrl(path) {
        const { data, error } = await this.download(path);
        if (error) return { data: null, error };
        return { data: { signedUrl: URL.createObjectURL(data) }, error: null };
      },
      async remove(paths) {
        const { error } = await from('files').delete().in('path', paths.map(full));
        return { data: null, error };
      },
    };
  }

  window.sb = { auth, from, rpc, storage: { from: bucket } };
})();
