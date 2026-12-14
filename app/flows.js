/* Flows: build the job an agent does on your site as boxes, like a Zapier zap. Every box says
   which events count (the filter), what done means (your definition, as a rule and in words) and
   where it happens. Live events from the collector mark each box working, waiting or failing. */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var get = function (p) { return fetch(p).then(function (r) { return r.json(); }); };
  var post = function (p, b) { return fetch(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(function (r) { return r.json(); }); };
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } };

  var STEPS = [["reach", "Reach"], ["understand", "Understand"], ["rules", "Rules"], ["act", "Act"], ["first_value", "First value"], ["account", "Account"], ["activated", "Activated"]];
  var STEP = {}; STEPS.forEach(function (s) { STEP[s[0]] = s[1]; });
  var EVENTS = [
    ["request", "a fetch", "Server tap: an agent fetched a URL"], ["agent_visit", "a visit", "Browser tag: a page view from an agent or an answer"],
    ["prompt_copy", "a copied prompt", "Browser tag"], ["form_start", "a form started", "Browser tag"], ["form_submit", "a form sent", "Browser tag"],
    ["api_call", "an API call", "Action tap"], ["mcp_session", "an MCP session", "Action tap"], ["tool_call", "a tool call", "Action tap"],
    ["first_value", "first value", "You send it: the person got a result"], ["claim_click", "a claim click", "The claim link was opened"],
    ["signup_from_agent", "a signup", "An account from the agent path"], ["activated", "activation", "You send it: the account did the thing"],
  ];
  var EV = {}; EVENTS.forEach(function (e) { EV[e[0]] = e[1]; });
  var KINDS = [["user", "In a chat"], ["browser", "Browser agent"], ["coding", "Coding agent"], ["search", "AI search"], ["crawler", "Crawler"], ["referral", "Person from an answer"]];
  var STATE = { working: "Working", waiting: "Waiting", failing: "Failing", stale: "Stale", quiet: "No traffic", unset: "Not set up" };
  var PROOF = { entered: "Entered", done: "Done", skipped: "Skipped ahead", errors: "Errors" };

  var flows = [], templates = [], flow = null, status = null, open = null, evid = null, es = null, saveT = 0, liveT = 0;

  function ago(ts) { var d = (Date.now() - Date.parse(ts)) / 1000; if (d < 60) return "just now"; if (d < 3600) return Math.round(d / 60) + " min ago"; if (d < 86400) return Math.round(d / 3600) + " h ago"; return Math.round(d / 86400) + " d ago"; }
  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " or " + a[a.length - 1]; }
  /** A rule in words: "a tool call, tool create_*, answered 2xx". */
  function say(r) {
    if (!r) return "Anything";
    var parts = [];
    parts.push(r.events && r.events.length ? list(r.events.map(function (e) { return EV[e] || e; })) : "any event");
    if (r.path) parts.push("at " + r.path);
    if (r.tool) parts.push("tool " + r.tool);
    if (r.method) parts.push("method " + r.method);
    if (r.kinds && r.kinds.length) parts.push("from " + list(r.kinds.map(function (k) { var x = KINDS.find(function (y) { return y[0] === k; }); return x ? x[1].toLowerCase() : k; })));
    if (r.status) parts.push("answered " + r.status);
    var s = parts.join(", "); return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function stOf(id) { return status && status.nodes.find(function (x) { return x.id === id; }); }

  /* ------------------------------------------------------------------ view */
  function vFlows(view, args) {
    view.innerHTML = '<p class="m-loading">Opening your flows…</p>';
    get("/api/flows").then(function (d) {
      flows = d.flows; templates = d.templates;
      var id = args[0] || store("aai:flow");
      flow = flows.find(function (f) { return f.id === id; }) || flows[0] || null;
      if (!flow) return start(view);
      store("aai:flow", flow.id);
      draw(view); refresh(view); live(view);
    });
  }

  function start(view) {
    view.innerHTML =
      '<header class="m-head"><div><p class="m-eyebrow">Build</p><h1>Flows</h1><p class="m-lede">Draw the job an agent does on your site, box by box. Each box says which events count, what done means and where it happens. Your live events then say whether each box is working.</p></div></header>' +
      '<section class="sec"><div class="sec-h"><h2>Start from a flow</h2><p>Every box is editable. You can add, move and delete boxes after.</p></div><div class="fl-tpls">' +
      templates.map(function (t) { return '<button class="fl-tpl" data-t="' + t.key + '"><b>' + esc(t.name) + "</b><span>" + esc(t.job) + "</span><i>" + t.boxes + " boxes</i></button>"; }).join("") + "</div></section>";
    $$("[data-t]", view).forEach(function (b) { b.addEventListener("click", function () { create(b.getAttribute("data-t")); }); });
  }
  function create(key) {
    get("/api/sites").then(function (s) {
      return post("/api/flows", { template: key, site: (s[0] && s[0].site) || "" });
    }).then(function (f) { store("aai:flow", f.id); location.hash = "#flows/" + f.id; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  }

  function draw(view) {
    var sm = status ? status.summary : null;
    view.innerHTML =
      '<header class="m-head fl-head"><div><p class="m-eyebrow">Build · Flows</p><h1 class="fl-name"><input id="fl-name" value="' + esc(flow.name) + '" aria-label="Flow name"></h1>' +
        '<p class="m-lede"><input id="fl-job" class="fl-job" value="' + esc(flow.job) + '" placeholder="The job, in one line: who asks, what the agent gets done" aria-label="The job"></p></div>' +
        '<div class="m-ctl">' +
          '<select id="fl-pick" aria-label="Flow">' + flows.map(function (f) { return '<option value="' + f.id + '"' + (f.id === flow.id ? " selected" : "") + ">" + esc(f.name) + "</option>"; }).join("") + '<option value="+">+ New flow…</option></select>' +
          '<input id="fl-site" class="fl-site" value="' + esc(flow.site) + '" placeholder="site, e.g. yourcompany.com" aria-label="Site">' +
          '<select id="fl-days" aria-label="Period">' + [1, 7, 30, 90].map(function (d) { return '<option value="' + d + '"' + (+(store("aai:days") || 30) === d ? " selected" : "") + ">Last " + (d === 1 ? "24 hours" : d + " days") + "</option>"; }).join("") + "</select>" +
          '<span class="live" id="fl-live"><i></i>Live</span></div></header>' +
      '<div class="fl-sum" id="fl-sum">' + summary(sm) + "</div>" +
      '<div class="fl-canvas"><div class="fl-col" id="fl-col">' + column() + "</div></div>" +
      '<p class="m-note">Your own agent can read this too: the dashboard\'s MCP server has <code>list_flows</code> and <code>get_flow_status</code>. A journey counts at a box only after it finished the box before; failing means errors in the last 7 days. Action-tap events have no status and count as 2xx; a browser form never proves a 2xx. Click any number to see the events behind it. <button class="fl-del-flow" id="fl-del">Delete this flow</button></p>';
    wire(view);
  }

  function summary(sm) {
    if (!sm) return '<span class="m-muted">Reading events…</span>';
    var stop = sm.stopsAt ? 'First box that isn\'t working: <a href="#" data-go="' + sm.stopsAt.id + '">' + esc(sm.stopsAt.title) + "</a>" : "Every box is working.";
    return '<div class="fl-k"><b>' + sm.working + "/" + sm.total + "</b><span>boxes working</span></div>" +
      '<div class="fl-k"><b>' + sm.journeys + "</b><span>journeys started</span></div>" +
      '<div class="fl-k"><b>' + sm.completed + "</b><span>got to the last box, in order</span></div>" +
      '<p class="fl-stop">' + stop + (sm.notSetUp ? " · " + sm.notSetUp + " box" + (sm.notSetUp === 1 ? "" : "es") + " not set up yet" : "") + "</p>" +
      '<label class="fl-bots"><input type="checkbox" id="fl-bots"' + (flow && flow.bots ? " checked" : "") + "> Count scripts and crawlers" +
        (sm.leftOut ? ' <span class="m-muted">(' + sm.leftOut + " event" + (sm.leftOut === 1 ? "" : "s") + " left out)</span>" : "") + "</label>";
  }

  /** The events behind a number, newest first: when, who, what, where, the answer. */
  function proofList(st, kind) {
    var list = (st.evidence && st.evidence[kind]) || [];
    var h = '<div class="fl-proof"><div class="fl-proof-h"><span><b>' + PROOF[kind] + "</b>, the newest " + list.length + " event" + (list.length === 1 ? "" : "s") + "</span>" + '<button type="button" class="fl-proof-x" data-proof="' + st.id + ":" + kind + '" aria-label="Close">×</button></div>';
    if (!list.length) return h + '<p class="m-muted">No events.</p></div>';
    return h + '<table><thead><tr><th>When</th><th>Agent</th><th>What</th><th>Where</th><th>Answer</th><th></th></tr></thead><tbody>' +
      list.map(function (x) {
        return "<tr><td title=\"" + esc(x.ts) + "\">" + ago(x.ts) + "</td><td>" + esc(x.agent) + (x.kind ? ' <span class="m-muted">' + esc(x.kind) + "</span>" : "") + "</td><td>" + esc(EV[x.event] || x.event) +
          "</td><td><code>" + esc((x.method && x.method !== "GET" ? x.method + " " : "") + x.at) + "</code></td><td>" + (x.status != null ? esc(x.status) : '<span class="m-muted">none</span>') +
          '</td><td><a href="#journey/' + encodeURIComponent(x.journey) + '">Journey</a></td></tr>';
      }).join("") + "</tbody></table></div>";
  }
  function num(st, kind, value, label, cls) {
    return '<button type="button" class="fl-num-btn' + (cls ? " " + cls : "") + '" data-proof="' + st.id + ":" + kind + '" aria-pressed="' + (evid === st.id + ":" + kind) + '" title="Show the events behind this number"><b>' + value + "</b> " + label + "</button>";
  }

  function column() {
    var h = '<div class="fl-node fl-trigger"><span class="fl-ico">⚡</span><div><small>Trigger</small><b>An agent arrives at ' + esc(flow.site || "your site") + "</b><p>From a chat, a browser agent, a coding agent or an AI search. Your taps send the events.</p></div></div>";
    flow.nodes.forEach(function (n, i) { h += plus(i) + node(n, i); });
    h += plus(flow.nodes.length);
    h += '<div class="fl-node fl-end"><span class="fl-ico">✓</span><div><small>End</small><b>The job is done</b><p>' + esc(flow.job || "Name the job above.") + "</p></div></div>";
    return h;
  }
  function plus(i) { return '<div class="fl-link"><button class="fl-plus" data-add="' + i + '" aria-label="Add a box here" title="Add a box here">+</button></div>'; }

  function node(n, i) {
    var st = stOf(n.id) || { id: n.id, state: "quiet", said: "Reading…", entered: { journeys: 0, events: 0 }, done: { journeys: 0, events: 0 }, journeys: 0, skipped: 0, failing: 0 };
    var pctDone = st.entered.journeys ? Math.min(100, Math.round((st.done.journeys / st.entered.journeys) * 100)) : 0;
    var proofKind = evid && evid.indexOf(n.id + ":") === 0 ? evid.slice(n.id.length + 1) : null;
    var stats = st.state === "unset" ? '<span class="fl-last">' + esc(st.said) + "</span>" :
      "<span>" + num(st, "entered", st.entered.journeys, "entered") + " · " + num(st, "done", st.done.journeys, "done") +
        (st.skipped ? " · " + num(st, "skipped", st.skipped, "skipped ahead") : "") +
        (st.failing ? " · " + num(st, "errors", st.failing, "errors in 7 days", "fl-err") : "") +
        (st.rate != null && st.done.journeys ? " · " + st.rate + "% of the box before" : "") + ' <span class="m-muted">journeys</span></span>' +
      '<span class="fl-last">' + (st.last ? "Last done " + ago(st.last.ts) + " by " + esc(st.last.agent) + " at <code>" + esc(st.last.at) + "</code>" : esc(st.said)) +
        (st.lastError ? ' · <span class="fl-err">Last error ' + ago(st.lastError.ts) + " by " + esc(st.lastError.agent) + " at <code>" + esc(st.lastError.at) + "</code> (" + esc(st.lastError.status) + ")</span>" : "") + "</span>" +
      (proofKind ? proofList(st, proofKind) : "");
    var isOpen = open === n.id;
    return '<article class="fl-node fl-box is-' + st.state + (isOpen ? " is-open" : "") + '" id="b-' + n.id + '" data-step="' + n.step + '">' +
      '<header class="fl-h"><span class="fl-num">' + (i + 1) + '</span><span class="fl-step">' + esc(STEP[n.step]) + '</span><h3>' + esc(n.title) + '</h3>' +
        '<span class="fl-pill is-' + st.state + '" title="' + esc(st.said) + '"><i></i>' + STATE[st.state] + "</span></header>" +
      '<div class="fl-where"><span>Where</span><code>' + esc(n.where || n.done.tool || n.done.path || "Anywhere") + "</code></div>" +
      '<dl class="fl-rules"><div><dt>Counts when</dt><dd>' + esc(say(n.filter)) + '</dd></div><div><dt>Done when</dt><dd>' + esc(say(n.done)) + "</dd></div></dl>" +
      (n.definition ? '<p class="fl-def"><span>Definition of done</span>' + esc(n.definition) + "</p>" : '<p class="fl-def is-empty"><span>Definition of done</span>Write what done means here, in words.</p>') +
      '<div class="fl-stats"><div class="fl-bar"><i style="width:' + pctDone + '%"></i></div>' + stats + "</div>" +
      '<footer class="fl-f"><button class="btn btn-ghost" data-edit="' + n.id + '">' + (isOpen ? "Close" : "Edit") + '</button><button class="btn btn-ghost" data-up="' + i + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move up">↑</button><button class="btn btn-ghost" data-down="' + i + '"' + (i === flow.nodes.length - 1 ? " disabled" : "") + ' aria-label="Move down">↓</button><button class="btn btn-ghost fl-rm" data-rm="' + i + '">Delete</button></footer>' +
      (isOpen ? editor(n) : "") + "</article>";
  }

  function ruleEditor(key, r, withStatus) {
    return '<fieldset class="fl-rule" data-rule="' + key + '"><legend>' + (key === "filter" ? "Counts when (the filter)" : "Done when (your definition, as a rule)") + "</legend>" +
      '<div class="fl-chips" role="group" aria-label="Events">' + EVENTS.map(function (e) {
        var on = (r.events || []).indexOf(e[0]) !== -1;
        return '<button type="button" class="fl-chip" aria-pressed="' + on + '" data-ev="' + e[0] + '" title="' + esc(e[2]) + '">' + esc(e[1]) + "</button>";
      }).join("") + '</div><p class="fl-hint">No event picked means any event.</p>' +
      '<div class="fl-row"><label>Path<input data-f="path" value="' + esc(r.path || "") + '" placeholder="/claim*, /signup  or  /regex/"></label>' +
      '<label>MCP tool<input data-f="tool" value="' + esc(r.tool || "") + '" placeholder="create_*, book_meeting"></label>' +
      (withStatus ? '<label>Method<select data-f="method"><option value="">Any</option>' + ["GET", "POST", "PUT", "PATCH", "DELETE"].map(function (m) { return "<option" + (r.method === m ? " selected" : "") + ">" + m + "</option>"; }).join("") + "</select></label>" : "") +
      (withStatus ? '<label>Answer<select data-f="status"><option value="">Any</option>' + ["2xx", "3xx", "4xx", "5xx"].map(function (s) { return '<option' + (r.status === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>" : "") + '</div><p class="fl-hint">MCP tool applies to tool calls, Path to everything else. Set both and either one counts.</p>' +
      '<div class="fl-chips fl-kinds" role="group" aria-label="Agents">' + KINDS.map(function (k) {
        return '<button type="button" class="fl-chip" aria-pressed="' + ((r.kinds || []).indexOf(k[0]) !== -1) + '" data-kind="' + k[0] + '">' + esc(k[1]) + "</button>";
      }).join("") + '</div><p class="fl-hint">No agent picked means every agent.</p></fieldset>';
  }
  function editor(n) {
    return '<div class="fl-ed" data-node="' + n.id + '">' +
      '<div class="fl-row"><label>Title<input data-n="title" value="' + esc(n.title) + '"></label>' +
      '<label>Station<select data-n="step">' + STEPS.map(function (s) { return '<option value="' + s[0] + '"' + (n.step === s[0] ? " selected" : "") + ">" + s[1] + "</option>"; }).join("") + "</select></label></div>" +
      '<label>Where it happens<input data-n="where" value="' + esc(n.where) + '" placeholder="/llms.txt, MCP tool create_project, the signup form"></label>' +
      '<label>Definition of done, in words<textarea data-n="definition" rows="2" placeholder="What has to be true for this box to count as done?">' + esc(n.definition) + "</textarea></label>" +
      ruleEditor("filter", n.filter, false) + ruleEditor("done", n.done, true) + "</div>";
  }

  /* ------------------------------------------------------------------ wiring */
  function wire(view) {
    $("#fl-pick").addEventListener("change", function (e) {
      if (e.target.value === "+") { flow = null; return start(view); }
      store("aai:flow", e.target.value); location.hash = "#flows/" + e.target.value;
    });
    $("#fl-days").addEventListener("change", function (e) { store("aai:days", e.target.value); refresh(view); });
    $("#fl-name").addEventListener("input", function (e) { flow.name = e.target.value; save(); });
    $("#fl-job").addEventListener("input", function (e) { flow.job = e.target.value; save(); });
    $("#fl-site").addEventListener("change", function (e) { flow.site = e.target.value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, ""); save(true); });
    $("#fl-del").addEventListener("click", function () {
      if (!window.confirm("Delete the flow “" + flow.name + "”? Events are kept.")) return;
      post("/api/flows", { delete: flow.id }).then(function () { store("aai:flow", ""); location.hash = "#flows"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    });
    $("#fl-sum").addEventListener("click", function (e) { var a = e.target.closest("[data-go]"); if (!a) return; e.preventDefault(); var b = $("#b-" + a.getAttribute("data-go")); if (b) { b.scrollIntoView({ behavior: "smooth", block: "center" }); b.classList.add("is-flash"); setTimeout(function () { b.classList.remove("is-flash"); }, 1600); } });
    $("#fl-sum").addEventListener("change", function (e) { if (e.target.id !== "fl-bots") return; if (e.target.checked) flow.bots = true; else delete flow.bots; save(true); });
    var col = $("#fl-col");
    col.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return;
      var d = t.dataset;
      if (d.proof) { evid = evid === d.proof || t.classList.contains("fl-proof-x") ? null : d.proof; return repaint(); }
      if (d.add != null) { var nn = { id: "n" + Math.random().toString(36).slice(2, 9), title: "A new step", step: "act", where: "", definition: "", filter: {}, done: {} }; flow.nodes.splice(+d.add, 0, nn); open = nn.id; save(true); return repaint(); }
      if (d.edit) { open = open === d.edit ? null : d.edit; return repaint(); }
      if (d.up != null) { move(+d.up, -1); return; }
      if (d.down != null) { move(+d.down, 1); return; }
      if (d.rm != null) { if (window.confirm("Delete the box “" + flow.nodes[+d.rm].title + "”?")) { flow.nodes.splice(+d.rm, 1); save(true); repaint(); } return; }
      if (d.ev || d.kind) {
        var n = nodeOf(t), rule = n[t.closest("[data-rule]").getAttribute("data-rule")];
        var k = d.ev ? "events" : "kinds", v = d.ev || d.kind, a = rule[k] || [];
        var i = a.indexOf(v); if (i === -1) a.push(v); else a.splice(i, 1);
        if (a.length) rule[k] = a; else delete rule[k];
        t.setAttribute("aria-pressed", i === -1);
        save(); paintSummary(n);
      }
    });
    col.addEventListener("input", function (e) {
      var t = e.target, n = nodeOf(t); if (!n) return;
      if (t.dataset.n) { n[t.dataset.n] = t.value; }
      else if (t.dataset.f) { var rule = n[t.closest("[data-rule]").getAttribute("data-rule")]; if (t.value) rule[t.dataset.f] = t.value; else delete rule[t.dataset.f]; }
      else return;
      save(); paintSummary(n);
    });
    col.addEventListener("change", function (e) { if (e.target.dataset.n === "step" || e.target.dataset.f === "status" || e.target.dataset.f === "method") { var n = nodeOf(e.target); if (n) { save(true); repaint(); } } });
  }
  function nodeOf(el) { var ed = el.closest("[data-node]") || el.closest(".fl-box"); if (!ed) return null; var id = ed.getAttribute("data-node") || ed.id.slice(2); return flow.nodes.find(function (n) { return n.id === id; }); }
  function move(i, by) { var j = i + by; if (j < 0 || j >= flow.nodes.length) return; var x = flow.nodes.splice(i, 1)[0]; flow.nodes.splice(j, 0, x); save(true); repaint(); }
  /** Update the box's read-only half while its editor stays open (so the cursor isn't lost). */
  function paintSummary(n) {
    var b = $("#b-" + n.id); if (!b) return;
    $(".fl-h h3", b).textContent = n.title;
    $(".fl-where code", b).textContent = n.where || n.done.tool || n.done.path || "Anywhere";
    var dd = $$(".fl-rules dd", b); dd[0].textContent = say(n.filter); dd[1].textContent = say(n.done);
    var def = $(".fl-def", b); def.classList.toggle("is-empty", !n.definition); def.innerHTML = "<span>Definition of done</span>" + esc(n.definition || "Write what done means here, in words.");
  }
  function repaint() {
    var col = $("#fl-col"); if (!col) return;
    col.innerHTML = column(); $("#fl-sum").innerHTML = summary(status ? status.summary : null);
  }
  function save(now) {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      post("/api/flows", { flow: flow }).then(function (f) {
        var i = flows.findIndex(function (x) { return x.id === f.id; }); if (i === -1) flows.push(f); else flows[i] = f;
        flow.updated = f.updated;
        var pick = $("#fl-pick"); if (pick) { var o = pick.querySelector('option[value="' + f.id + '"]'); if (o) o.textContent = f.name; }
        refresh();
      });
    }, now ? 0 : 500);
  }
  function refresh() {
    if (!flow) return;
    var days = +(store("aai:days") || 30);
    get("/api/flow-status?id=" + encodeURIComponent(flow.id) + "&days=" + days).then(function (s) {
      if (!s || s.error || !flow || s.id !== flow.id) return;
      status = s;
      if (open && $(".fl-ed")) { // keep the open editor: repaint the other boxes' numbers only
        flow.nodes.forEach(function (n, i) { if (n.id === open) return; var b = $("#b-" + n.id); if (b) b.outerHTML = node(n, i); });
        var ob = $("#b-" + open), st = stOf(open);
        if (ob && st) { ob.className = ob.className.replace(/is-(working|waiting|failing|stale|quiet)/, "is-" + st.state); var pill = $(".fl-pill", ob); pill.className = "fl-pill is-" + st.state; pill.innerHTML = "<i></i>" + STATE[st.state]; }
        $("#fl-sum").innerHTML = summary(s.summary);
      } else repaint();
    });
  }
  function live() {
    if (es) return;
    try {
      es = new EventSource("/api/stream");
      es.onmessage = function (m) {
        if (!flow || (location.hash || "").indexOf("#flows") !== 0) return;
        var e = JSON.parse(m.data); if (flow.site && e.site !== flow.site) return;
        var l = $("#fl-live"); if (l) { l.classList.add("is-on"); setTimeout(function () { l.classList.remove("is-on"); }, 600); }
        clearTimeout(liveT); liveT = setTimeout(refresh, 1200);
      };
    } catch (_) {}
  }

  var M = window.AAIMeasure;
  if (M) {
    M.views.flows = vFlows;
    var title = M.title;
    M.title = function (v) { return v === "flows" ? "Flows" : title(v); };
  }
})();
