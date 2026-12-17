// Thin API client. Every screen talks to the FastAPI backend through these helpers.
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function request(method, url, body, isForm = false) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    if (isForm) opts.body = body;
    else { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  }
  let res;
  try { res = await fetch(url, opts); }
  catch (e) { throw new ApiError(0, "Cannot reach the ROADGUARD AI server. Is it running?"); }
  if (res.status === 204) return null;
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    let msg = typeof data === "string" ? data : data.detail;
    if (Array.isArray(msg)) msg = msg.map(d => `${(d.loc || []).slice(-1)[0]}: ${d.msg}`).join("; ");
    throw new ApiError(res.status, msg || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  get: (u) => request("GET", u),
  post: (u, b) => request("POST", u, b ?? {}),
  put: (u, b) => request("PUT", u, b),
  patch: (u, b) => request("PATCH", u, b),
  del: (u) => request("DELETE", u),
  upload(url, file, onProgress) {
    // XMLHttpRequest gives real upload progress.
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const fd = new FormData();
      fd.append("file", file);
      xhr.open("POST", url);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new ApiError(xhr.status, (data && data.detail) || `Upload failed (${xhr.status})`));
      };
      xhr.onerror = () => reject(new ApiError(0, "Upload failed: server unreachable."));
      xhr.send(fd);
    });
  },
  stream(sessionId, onMessage) {
    // Server-Sent Events with automatic close when the job ends.
    const es = new EventSource(`/api/sessions/${sessionId}/stream`);
    es.onmessage = (e) => {
      const d = JSON.parse(e.data);
      onMessage(d);
      if (["completed", "failed", "cancelled"].includes(d.status)) es.close();
    };
    es.onerror = () => es.close();
    return () => es.close();
  },
};
