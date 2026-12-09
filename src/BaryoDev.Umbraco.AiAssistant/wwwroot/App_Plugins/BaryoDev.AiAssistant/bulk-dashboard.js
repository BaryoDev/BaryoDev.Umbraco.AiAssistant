import { Base, call, esc } from "./common.js";

const BASE = "/App_Plugins/BaryoDev.AiAssistant";
const V = new URL(import.meta.url).search;
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 134 32" role="img" aria-label="baryo.dev"><rect x="0" y="0" width="32" height="32" rx="8" fill="#0b7a55"/><path d="M9 8v16h7a5 5 0 0 0 0-10h-3" fill="none" stroke="#fbf7ee" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="9" r="2.4" fill="#ffcd3c"/><text x="40" y="22" font-family="'Plus Jakarta Sans', system-ui, sans-serif" font-size="18" font-weight="700" fill="currentColor">baryo.dev</text></svg>`;

// A uui-tag. The default color is the quiet secondary look, the others are solid.
function tag(color, text) {
  return color === "default"
    ? `<uui-tag look="secondary">${text}</uui-tag>`
    : `<uui-tag look="primary" color="${color}">${text}</uui-tag>`;
}

const FACTS_COLOR = { Passed: "positive", Failed: "danger", NotApplicable: "default" };

// uui-select reuses option elements and only writes the native value when it changes,
// so the native select is synced after render. Setting .value keeps it readable at once.
function setOptions(select, list, want = "") {
  const pick = list.some((o) => o.value === want) ? want : "";
  select.placeholder = list.find((o) => o.value === "")?.name ?? "";
  select.options = list.map((o) => ({ ...o, selected: o.value === pick }));
  select.value = pick;
  select.updateComplete.then(() => {
    const native = select.shadowRoot?.querySelector("#native");
    if (!native) return;
    const i = [...native.options].findIndex((o, n) => n > 0 && o.value === pick);
    if (i > 0) native.selectedIndex = i;
  });
}

const KINDS = [
  ["Polish", "Polish the wording"],
  ["Seo", "SEO title, description and share text"],
  ["Alt", "Alt text for images"],
  ["Translate", "Translate to another language"],
];

class AiAssistantBulkDashboard extends Base {
  #job = null;
  #jobs = [];
  #estimate = null;
  #error = "";
  #message = "";
  #busy = false;
  #timer = null;
  #configured = true;

  connectedCallback() {
    super.connectedCallback?.();
    this.#render();
    this.#refresh();
  }

  disconnectedCallback() {
    super.disconnectedCallback?.();
    clearTimeout(this.#timer);
  }

  async #refresh() {
    try {
      const status = await call(this, "/status");
      this.#configured = status.configured;
      this.#jobs = await call(this, "/bulk/jobs");
      const open = this.#job?.id ?? this.#jobs.find((j) => j.state === "Running" || j.state === "Stopped")?.id ?? this.#jobs[0]?.id;
      this.#job = open ? await call(this, `/bulk/jobs/${open}`) : null;
    } catch (e) {
      this.#error = e.message;
    }
    this.#render();
    clearTimeout(this.#timer);
    if (this.#job?.state === "Running") this.#timer = setTimeout(() => this.#refresh(), 3000);
  }

  #request(confirm) {
    const kind = this.querySelector("#ai-kind").value;
    const root = this.querySelector(kind === "Alt" ? "#ai-media" : "#ai-node");
    const picked = root?.selection?.[0] ?? root?.value ?? "";
    const type = this.querySelector("#ai-type")?.selection?.[0] ?? this.querySelector("#ai-type")?.value ?? "";
    return {
      kind,
      nodeId: picked.trim() || null,
      includeDescendants: this.querySelector("#ai-desc").checked,
      documentType: type.trim() || null,
      culture: this.querySelector("#ai-culture")?.value.trim() || null,
      overwrite: this.querySelector("#ai-overwrite")?.checked ?? false,
      confirm,
    };
  }

  async #act(fn) {
    this.#busy = true;
    this.#error = "";
    this.#message = "";
    this.#render();
    try { await fn(); } catch (e) { this.#error = e.message; }
    this.#busy = false;
    this.#render();
  }

  #doEstimate() {
    this.#estimate = null;
    return this.#act(async () => { this.#estimate = await call(this, "/bulk/estimate", "POST", this.#request(false)); });
  }

  #doStart() {
    const req = this.#request(true);
    const e = this.#estimate;
    const cost = e?.estimatedCost == null ? "an unknown cost (no price is set)" : `about ${e.estimatedCost.toFixed(2)} USD`;
    if (!confirm(`Start this run? It will use ${cost}. This is an estimate.`)) return;
    return this.#act(async () => {
      const s = await call(this, "/bulk/start", "POST", req);
      this.#estimate = null;
      this.#job = null;
      await this.#refresh();
      this.#message = `Started ${s.items} items.`;
    });
  }

  #item(action, itemId, method = "POST", body = undefined) {
    return this.#act(async () => {
      const r = await call(this, `/bulk/jobs/${this.#job.id}/${action.replace("{item}", itemId)}`, method, body);
      this.#job = r.job ?? r;
      if (r.result) this.#message = `Accepted ${r.result.accepted}. Skipped ${r.result.skippedFactsFailed} that failed the facts check.${r.result.failed ? ` ${r.result.failed} could not be saved: ${r.result.firstError}` : ""}`;
    });
  }

  #edit(item, field) {
    const text = prompt("Edit the suggestion", field.edited ?? field.suggestion ?? "");
    if (text === null) return;
    return this.#item("items/{item}", item.id, "PUT", { alias: field.alias, value: text });
  }

  #setup() {
    const hasDocPicker = customElements.get("umb-input-document") && customElements.get("umb-input-document-type");
    return `
      <uui-box headline="New bulk run">
        <div class="ai-row"><label for="ai-kind">Job</label>
          <uui-select id="ai-kind" label="Job"></uui-select></div>
        <div class="ai-row"><label>Content node</label>
          ${hasDocPicker ? `<umb-input-document id="ai-node" max="1"></umb-input-document>` : `<uui-input id="ai-node" label="Content node" placeholder="Node key (GUID)"></uui-input>`}
          <uui-checkbox id="ai-desc" label="Include everything below it" checked>Include everything below it</uui-checkbox></div>
        <div class="ai-row"><label>Media item or folder (alt text)</label>
          ${customElements.get("umb-input-media") ? `<umb-input-media id="ai-media" max="1"></umb-input-media>` : `<uui-input id="ai-media" label="Media item or folder (alt text)" placeholder="Media key (GUID)"></uui-input>`}
          <div class="ai-note">Alt text runs use this field. Leave it empty and the document type field to scan every Image item.</div></div>
        <div class="ai-row"><label>Or document type</label>
          ${hasDocPicker ? `<umb-input-document-type id="ai-type" max="1"></umb-input-document-type>` : `<uui-input id="ai-type" label="Or document type" placeholder="Alias or key"></uui-input>`}</div>
        <div class="ai-row"><label for="ai-culture">Language</label><uui-input id="ai-culture" label="Language" placeholder="for example fil-PH"></uui-input><div class="ai-note">Translate: the language to translate into. Other jobs: leave empty for every language, or enter one to limit the run to it.</div></div>
        <div class="ai-row"><uui-checkbox id="ai-overwrite" label="Replace text that already exists">Replace text that already exists</uui-checkbox></div>
        <div class="ai-row">
          <uui-button look="secondary" id="ai-estimate" label="Estimate cost">Estimate cost</uui-button>
          <uui-button look="primary" color="positive" id="ai-start" label="Start" disabled>Start</uui-button>
        </div>
        <div id="ai-est"></div>
      </uui-box>`;
  }

  #estimateText() {
    const e = this.#estimate;
    const cost = e.estimatedCost == null ? "unknown (no price is set)" : `${e.estimatedCost.toFixed(2)} USD`;
    return `<div class="ai-msg" role="status">${e.items} items on ${e.nodes} nodes${e.skipped ? `, ${e.skipped} skipped` : ""}${e.noAccess ? `, ${e.noAccess} left out because you cannot edit them` : ""}${e.truncated ? ", list cut at the limit" : ""}.
      About ${e.inputTokens.toLocaleString()} input and ${e.outputTokens.toLocaleString()} output tokens. Estimated cost ${cost}. This is an estimate.
      ${e.fitsCap ? "" : `<br><strong>${esc(e.capMessage)}</strong>`}</div>`;
  }

  #queue() {
    const j = this.#job;
    if (!j) return `<uui-box headline="Results"><div class="ai-note">No runs yet.</div></uui-box>`;
    const active = j.state === "Running" || j.state === "Stopped";
    const rows = j.items.map((i) => {
      const facts = { Passed: "Passed", Failed: "Failed", NotApplicable: "Not checked", Pending: "" }[i.facts];
      const fields = i.fields.map((f) => `<div><strong>${esc(f.alias)}</strong>
        <div class="ai-cols"><div class="ai-orig">${esc(f.sourceText ?? f.original)}</div><div class="ai-sug">${f.suggestion == null ? "" : esc(f.edited ?? f.suggestion)}</div></div></div>`).join("");
      const buttons = i.state === "Ready"
        ? `<uui-button look="secondary" data-a="accept" data-i="${i.id}" label="Accept">Accept</uui-button>
           ${i.fields.map((f) => { const t = i.fields.length > 1 ? `Edit ${esc(f.alias)}` : "Edit"; return `<uui-button look="secondary" data-a="edit" data-i="${i.id}" data-f="${esc(f.alias)}" label="${t}">${t}</uui-button>`; }).join("")}
           <uui-button look="secondary" data-a="reject" data-i="${i.id}" label="Reject">Reject</uui-button>`
        : i.state === "Accepted" && !i.published && j.kind !== "Alt" ? `<uui-button look="secondary" data-a="publish" data-i="${i.id}" label="Publish">Publish</uui-button>` : "";
      return `<uui-table-row><uui-table-cell>${esc(i.name)}<div class="ai-note">${esc(i.state)}${i.published ? ", published" : ""}${i.reason ? `: ${esc(i.reason)}` : ""}</div></uui-table-cell>
        <uui-table-cell>${fields}</uui-table-cell>
        <uui-table-cell>${facts ? tag(FACTS_COLOR[i.facts] ?? "default", `Facts: ${facts}`) : ""}${i.missing.length ? `<div class="ai-note">Missing: ${esc(i.missing.join(", "))}</div>` : ""}${i.notes?.length ? `<div class="ai-note">Length: ${esc(i.notes.join("; "))}</div>` : ""}</uui-table-cell>
        <uui-table-cell><div class="ai-actions">${buttons}</div></uui-table-cell></uui-table-row>`;
    }).join("");
    return `<uui-box headline="${esc(`${j.kind} run: ${j.state}`)}">
      ${j.message ? `<div class="ai-msg ai-msg--warning" role="status">${esc(j.message)}</div>` : ""}
      <div class="ai-row">
        ${active ? `<uui-button look="secondary" id="ai-cancel" label="Cancel run">Cancel run</uui-button>` : ""}
        ${j.state === "Stopped" ? `<uui-button look="secondary" id="ai-resume" label="Resume">Resume</uui-button>` : ""}
        <uui-button look="primary" color="positive" id="ai-acceptall" label="Accept all that passed the facts check" ${j.items.some((i) => i.state === "Ready") ? "" : "disabled"}>Accept all that passed the facts check</uui-button>
      </div>
      <div class="ai-note">Accepting saves a draft. Publishing is a separate step. Suggestions that failed the facts check are never accepted in bulk.</div>
      <div class="ai-scroll"><uui-table><uui-table-head><uui-table-head-cell>Item</uui-table-head-cell><uui-table-head-cell>Original and suggestion</uui-table-head-cell><uui-table-head-cell>Facts check</uui-table-head-cell><uui-table-head-cell></uui-table-head-cell></uui-table-head>${rows}</uui-table></div>
    </uui-box>`;
  }

  // The form is built once so a re-render never empties it before it is read.
  #render() {
    if (!this.querySelector("#ai-setup")) {
      this.innerHTML = `
        <link rel="stylesheet" href="${BASE}/dashboard.css${V}">
        <div class="ai-wrap"><div class="ai-head">${LOGO}<h1 class="ai-title">AI Assistant</h1></div><div id="ai-top"></div><div id="ai-setup">${this.#setup()}</div><div id="ai-queue"></div></div>`;
      setOptions(this.querySelector("#ai-kind"), KINDS.map(([value, name]) => ({ name, value })), "Polish");
      this.querySelector("#ai-estimate").onclick = () => this.#doEstimate();
      this.querySelector("#ai-start").onclick = () => this.#doStart();
    }
    this.querySelector("#ai-top").innerHTML = `
        ${this.#error ? `<div class="ai-msg ai-msg--danger" role="alert">${esc(this.#error)}</div>` : ""}
        ${this.#message ? `<div class="ai-msg ai-msg--positive" role="status">${esc(this.#message)}</div>` : ""}
        ${this.#configured ? "" : `<div class="ai-msg ai-msg--warning" role="status">Add an API key in Settings.</div>`}`;
    this.querySelector("#ai-estimate").disabled = this.#busy;
    const e = this.#estimate;
    this.querySelector("#ai-start").disabled = this.#busy || !e || !e.items || !e.fitsCap;
    this.querySelector("#ai-est").innerHTML = e ? this.#estimateText() : `<div class="ai-note">Pick what to include, then estimate the cost. Nothing is sent to Claude until you start.</div>`;
    this.querySelector("#ai-queue").innerHTML = this.#queue();
    const on = (sel, fn) => { const el = this.querySelector(sel); if (el) el.onclick = fn; };
    on("#ai-cancel", () => confirm("Cancel this run? Items already done stay in the list.") && this.#item("cancel"));
    on("#ai-resume", () => this.#item("resume").then(() => this.#refresh()));
    on("#ai-acceptall", () => confirm("Accept every ready suggestion that passed the facts check? Each is saved as a draft.") && this.#item("accept-all"));
    for (const b of this.querySelectorAll("uui-button[data-a]")) {
      const item = this.#job.items.find((i) => i.id === b.dataset.i);
      b.onclick = () => {
        if (b.dataset.a === "edit") return this.#edit(item, item.fields.find((f) => f.alias === b.dataset.f) ?? item.fields[0]);
        if (b.dataset.a === "accept" && item.facts === "Failed") {
          if (!confirm("This suggestion failed the facts check. Accept it anyway? It is saved as a draft.")) return;
          return this.#item(`items/{item}/accept`, item.id, "POST", { acceptFailedFacts: true });
        }
        return this.#item(`items/{item}/${b.dataset.a}`, item.id);
      };
    }
  }
}

customElements.define("baryodev-ai-assistant-bulk", AiAssistantBulkDashboard);
export default AiAssistantBulkDashboard;
