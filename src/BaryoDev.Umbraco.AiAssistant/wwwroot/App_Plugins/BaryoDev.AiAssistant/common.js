// Shared by the dashboards. Plain custom elements with no build step, the same approach as the
// PWA dashboard: Umbraco 17 calls provideContext() on a dashboard element as it mounts, which a bare
// HTMLElement lacks, so the base comes from the backoffice's own UmbElementMixin.
export const API = "/umbraco/management/api/v1/ai-assistant";

export const Base = await import("@umbraco-cms/backoffice/element-api")
  .then(({ UmbElementMixin }) => UmbElementMixin(HTMLElement))
  .catch(() => HTMLElement);

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const tokens = new WeakMap();

async function token(host) {
  if (!tokens.has(host)) {
    tokens.set(host, Promise.all([
      import("@umbraco-cms/backoffice/context-api"),
      import("@umbraco-cms/backoffice/auth"),
    ]).then(([{ UmbContextConsumer }, { UMB_AUTH_CONTEXT }]) => {
      const consumer = new UmbContextConsumer(host, UMB_AUTH_CONTEXT);
      const auth = consumer.asPromise();
      consumer.request();
      return auth;
    }).catch(() => null));
  }
  const auth = await tokens.get(host);
  return auth ? auth.getLatestToken() : null;
}

/** Calls the management API with the signed-in user's token. Throws an Error with the server's plain message. */
export async function call(host, path, method = "GET", body = undefined) {
  const t = await token(host);
  const headers = { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
  const response = await fetch(API + path, { method, credentials: "same-origin", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (response.status === 401 || response.status === 403) throw new Error("You do not have access to this.");
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.json()).detail ?? ""; } catch { /* no body */ }
    throw new Error(detail || `Request failed (${response.status}).`);
  }
  return (response.headers.get("content-type") ?? "").includes("json") ? response.json() : null;
}

