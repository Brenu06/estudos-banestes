/** Cliente HTTP da API (cookies de sessão httpOnly). */
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(method, url, body) {
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : { 'X-Requested-With': 'banestes' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError(data?.error || `Erro ${res.status}`, res.status);
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, b = {}) => request('POST', u, b),
  put: (u, b = {}) => request('PUT', u, b),
  del: (u) => request('DELETE', u),
};

/** API com prefixo do concurso */
export const capi = (cid) => ({
  get: (u) => api.get(`/c/${cid}${u}`),
  post: (u, b) => api.post(`/c/${cid}${u}`, b),
  put: (u, b) => api.put(`/c/${cid}${u}`, b),
  del: (u) => api.del(`/c/${cid}${u}`),
});
