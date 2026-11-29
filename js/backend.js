/*
 * Neon backend for House Expenses.
 *  - Login:    Neon Auth (Managed Better Auth), email + password with an emailed 6-digit code.
 *  - Data:     Neon Data API (PostgREST) – same query style as before: sb.from('expenses').select()...
 *  - Files:    receipts and the Excel template are stored in the private `files` table
 *              (base64), protected by the same household-members rule as everything else.
 * Exposes window.sb, then loads the app.
 */
import { createClient, BetterAuthVanillaAdapter } from 'https://cdn.jsdelivr.net/npm/@neondatabase/neon-js@0.8.0-beta/+esm';

const cfg = window.APP_CONFIG;

const client = createClient({
  auth: {
    url: cfg.NEON_AUTH_URL,
    adapter: BetterAuthVanillaAdapter({ fetchOptions: { credentials: 'include' } }),
  },
  dataApi: { url: cfg.NEON_DATA_API_URL },
});

/* ---------- file storage on top of the `files` table ---------- */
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
      const q = opts.upsert ? client.from('files').upsert(row, { onConflict: 'path' }) : client.from('files').insert(row);
      const { error } = await q;
      return { data: error ? null : { path }, error };
    },
    async download(path) {
      const { data, error } = await client.from('files').select('content_type,data_b64').eq('path', full(path)).maybeSingle();
      if (error) return { data: null, error };
      if (!data) return { data: null, error: { message: 'File not found' } };
      return { data: base64ToBlob(data.data_b64, data.content_type), error: null };
    },
    async list(prefix = '', opts = {}) {
      const like = full(prefix ? prefix.replace(/\/?$/, '/') : '') + (opts.search ? `%${opts.search}%` : '%');
      const { data, error } = await client.from('files').select('path,size_bytes,created_at,updated_at').like('path', like);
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
      const { error } = await client.from('files').delete().in('path', paths.map(full));
      return { data: null, error };
    },
  };
}

window.sb = {
  auth: client.auth,
  from: (t) => client.from(t),
  rpc: (fn, args) => client.rpc(fn, args || {}),
  storage: { from: bucket },
};

await import('./app.js');
