// Factory dashboard front end. No libraries. All text from GitHub is set with
// textContent, never as HTML, so issue or comment content can't inject markup.
{
  const $ = (id) => document.getElementById(id);
  const STAGES = [
    ["planning", "Planning", false],
    ["plan-ready", "Approve plan", true],
    ["building", "Building", false],
    ["in-review", "Review, preview, merge", true],
    ["done", "Deploy approved", true],
  ];
  const STAGE_LABEL = {
    queued: "queued", planning: "planning", "plan-ready": "plan ready", building: "building",
    "in-review": "in review", failed: "failed", done: "done", closed: "closed",
  };
  let current = null;
  let busy = false;

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) node.append(c);
    return node;
  }

  async function call(path, { method = "GET", body } = {}) {
    const res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body !== undefined ? { "Content-Type": "application/json", "X-Factory": "1" } : { "X-Factory": "1" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { showSignedOut(); throw new Error(data.error || "Sign in required"); }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://github.com/") ? u : "#");
  const when = (iso) => { try { return new Date(iso).toLocaleString(); } catch { return ""; } };

  function showSignedOut(message) {
    $("app").hidden = true;
    $("who").hidden = true;
    $("signed-out").hidden = false;
    $("config-msg").hidden = !message;
    $("config-msg").textContent = message || "";
  }

  async function boot() {
    try {
      const res = await fetch("/api/me", { credentials: "same-origin" });
      if (res.status === 503) return showSignedOut((await res.json()).error);
      if (!res.ok) return showSignedOut();
      const me = await res.json();
      $("login").textContent = me.login;
      $("repo").textContent = me.repo;
      $("who").hidden = false;
      $("signed-out").hidden = true;
      $("app").hidden = false;
      await refreshList();
      route();
    } catch {
      showSignedOut("Couldn't reach the dashboard API.");
    }
  }

  async function refreshList() {
    const jobs = await call("/api/jobs");
    const list = $("job-list");
    list.replaceChildren(...jobs.map((j) => el("li", {},
      el("a", { href: `#job-${j.number}`, "aria-current": String(current === j.number) },
        el("span", { class: "t", text: j.title }),
        el("span", { class: "m" },
          el("span", { text: `#${j.number}` }),
          el("span", { class: `chip ${j.stage}`, text: STAGE_LABEL[j.stage] || j.stage }))))));
    $("jobs-empty").hidden = jobs.length > 0;
  }

  function show(view) {
    for (const v of ["view-empty", "view-new", "view-job"]) $(v).hidden = v !== view;
  }

  function route() {
    const m = /^#job-(\d+)$/.exec(location.hash);
    if (location.hash === "#new") { current = null; show("view-new"); $("f-title").focus(); }
    else if (m) { current = Number(m[1]); loadJob(current); }
    else { current = null; show("view-empty"); }
    for (const a of document.querySelectorAll(".job-list a")) a.setAttribute("aria-current", String(a.getAttribute("href") === location.hash));
  }

  function setMsg(text, ok) {
    const m = $("job-msg");
    m.hidden = !text;
    m.textContent = text || "";
    m.className = ok ? "ok" : "error";
  }

  function feedbackBox(label, button, action, { required, cls } = {}) {
    const id = `fb-${action}`;
    const area = el("textarea", { id, rows: "3", maxlength: "8000" });
    const go = el("button", { type: "button", class: cls || "", text: button });
    go.addEventListener("click", () => act(action, { feedback: area.value }, required && !area.value.trim() ? "Write what to change first." : null));
    return el("div", { class: "box" }, el("label", { for: id, text: label }), area, el("div", { class: "row" }, go));
  }

  function renderActions(job) {
    const box = $("job-actions");
    const items = [];
    if (job.stage === "plan-ready") {
      const ok = el("button", { type: "button", text: "Approve plan and build (Gate 1)" });
      ok.addEventListener("click", () => act("approve", {}));
      items.push(el("div", { class: "box" }, el("p", { text: "Read the plan below with checklist 12.1 of the SOP, then approve or ask for changes." }), ok));
      items.push(feedbackBox("Ask for a different plan", "Re-plan", "replan"));
    } else if (job.stage === "failed" || job.stage === "queued") {
      items.push(feedbackBox("Try planning again (optional notes)", "Re-plan", "replan"));
    }
    if (job.pr && job.pr.state === "open") items.push(feedbackBox("Send the pull request back with changes", "Revise", "revise", { required: true }));
    if (job.state === "open") {
      const stop = el("button", { type: "button", class: "danger", text: "Cancel job" });
      stop.addEventListener("click", () => { if (stop.dataset.confirm) act("cancel", {}); else { stop.dataset.confirm = "1"; stop.textContent = "Click again to cancel the job"; } });
      items.push(el("div", {}, stop));
    }
    box.replaceChildren(...items);
  }

  function renderPipeline(stage) {
    const order = STAGES.map((s) => s[0]);
    const idx = stage === "done" ? order.length : order.indexOf(stage);
    $("pipeline").replaceChildren(...STAGES.map(([key, label, gate], i) =>
      el("li", { class: [i < idx ? "done" : i === idx ? "now" : "", gate ? "gate" : ""].join(" ").trim(), text: label })));
  }

  async function loadJob(n) {
    try {
      const job = await call(`/api/jobs/${n}`);
      if (current !== n) return;
      show("view-job");
      $("job-title").textContent = `#${job.number} ${job.title}`;
      $("job-link").href = safeUrl(job.url);
      renderPipeline(job.stage);
      renderActions(job);
      $("job-body").textContent = job.body;
      const plans = job.comments.filter((c) => c.plan);
      $("job-plan").hidden = plans.length === 0;
      $("plan-body").textContent = plans.length ? plans[plans.length - 1].body : "";
      $("job-pr").hidden = !job.pr;
      if (job.pr) {
        $("pr-link").href = safeUrl(job.pr.url);
        $("pr-link").textContent = `Pull request #${job.pr.number}`;
        $("pr-state").textContent = job.pr.merged ? "merged" : job.pr.state;
        $("runs").replaceChildren(...job.runs.map((r) => el("li", {},
          el("a", { href: safeUrl(r.url), target: "_blank", rel: "noopener noreferrer", text: r.name }),
          document.createTextNode(` · ${r.conclusion || r.status}`))));
      }
      // Plans are shown in full above; the activity list only notes them.
      $("comments").replaceChildren(...job.comments.map((c) => el("li", {},
        el("div", { class: "who", text: `${c.author === "factory" ? "Factory" : "You"} · ${when(c.created_at)}` }),
        c.plan ? el("p", { text: "Posted a plan (shown above if it is the latest)." })
               : el("pre", { class: "text", text: c.body }))));
    } catch (e) {
      show("view-job");
      setMsg(e.message);
    }
  }

  async function act(action, body, invalid) {
    if (invalid) return setMsg(invalid);
    if (busy || current === null) return;
    busy = true;
    for (const b of $("job-actions").querySelectorAll("button")) b.disabled = true;
    try {
      await call(`/api/jobs/${current}/${action}`, { method: "POST", body });
      setMsg({ approve: "Approved. The build starts in a moment.", replan: "Sent. A new plan is on its way.",
        revise: "Sent. The agent is revising the pull request.", cancel: "Job cancelled." }[action], true);
      await Promise.all([refreshList(), loadJob(current)]);
    } catch (e) {
      setMsg(e.message);
    } finally {
      busy = false;
      for (const b of $("job-actions").querySelectorAll("button")) b.disabled = false;
    }
  }

  $("view-new").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const msg = $("new-msg");
    const data = Object.fromEntries(new FormData(form));
    if (!data.title.trim() || !data.what.trim()) { msg.hidden = false; msg.textContent = "Add a title and describe what to build."; return; }
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      const job = await call("/api/jobs", { method: "POST", body: data });
      form.reset();
      msg.hidden = true;
      await refreshList();
      location.hash = `#job-${job.number}`;
    } catch (e) {
      msg.hidden = false;
      msg.textContent = e.message;
    } finally {
      submit.disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    try { await call("/auth/logout", { method: "POST", body: {} }); } catch { /* signed out either way */ }
    showSignedOut();
  });

  window.addEventListener("hashchange", () => { setMsg(""); route(); });
  setInterval(() => {
    if (document.hidden || $("app").hidden) return;
    refreshList().catch(() => {});
    if (current !== null && !busy) loadJob(current);
  }, 20000);

  boot();
}
