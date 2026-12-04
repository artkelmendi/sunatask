(() => {
  "use strict";

  const { creators, assignees, priorities, statuses, mutate } = window.SunaModel;
  const api = (window.SUNATASK_API || "").trim().replace(/\/$/, "");
  const demo = new URLSearchParams(location.search).get("demo") === "1" ||
    location.protocol === "file:" || (!api && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
  const demoKey = "sunatask-demo-v1";
  const sessionKey = "sunatask-session:" + api;
  const lastCreatorKey = "sunatask-creator";
  const $ = id => document.getElementById(id);
  const dateOptions = { timeZone: "Europe/Tirane" };
  const dayFormat = new Intl.DateTimeFormat("sq", { ...dateOptions, day: "numeric", month: "short" });
  const fullFormat = new Intl.DateTimeFormat("sq", { ...dateOptions, dateStyle: "medium", timeStyle: "short" });
  const todayFormat = new Intl.DateTimeFormat("sq", { ...dateOptions, weekday: "long", day: "numeric", month: "long" });
  const dueFormat = new Intl.DateTimeFormat("sq", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  const editor = $("editor");
  const form = $("task-form");
  const board = $("board");
  const history = $("history");
  let tasks = [];
  let token = readStorage(sessionKey);
  let view = "board";
  let ready = false;
  let fetching = false;
  let saving = false;
  let dragged = "";
  let draft = null;
  let toastTimer;

  function readStorage(key) {
    try { return localStorage.getItem(key) || ""; } catch { return ""; }
  }

  function saveStorage(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      return true;
    } catch { return false; }
  }

  function escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  function icon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function avatar(name) {
    return `<span class="assignee"><span class="avatar ${escape(name.toLowerCase())}" aria-hidden="true">${escape(name[0])}</span>${escape(name)}</span>`;
  }

  function priority(value) {
    return `<span class="priority ${escape(value)}">${escape(priorities[value])}</span>`;
  }

  function time(value, formatter = dayFormat, label = "") {
    const date = new Date(value);
    return `<time datetime="${escape(value)}" title="${escape(fullFormat.format(date))}" data-label="${label}">${escape(formatter.format(date))}</time>`;
  }

  function options(values, placeholder) {
    const items = Array.isArray(values) ? values.map(value => [value, value]) : Object.entries(values);
    const empty = placeholder ? `<option value="">${placeholder}</option>` : "";
    return empty + items.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  }

  function sampleTasks() {
    const examples = [
      ["Vizualet e koleksionit të ri", "Përgatit kopertinën, karuselin dhe versionet për story.", "Anjesa", "Arti", "high", "todo", 3, 4],
      ["Modelet për Instagram Stories", "Përgatit tri modele për njoftimet e javës.", "Agoni", "Egonisi", "normal", "todo", 2, 6],
      ["Baneri për faqen kryesore", "Përshtat vizualin për desktop dhe celular.", "Loci", "Arti", "high", "doing", 4, 2],
      ["Formatet për reklamat", "Eksporto vizualet katrore dhe vertikale.", "Arti", "Egonisi", "normal", "doing", 3, 3],
      ["Materialet për vitrinën", "Përgatit versionin për shtyp për ekipin e dyqanit.", "Anjesa", "Egonisi", "normal", "done", 6],
      ["Kopertinat për Reels", "Përditëso kopertinat me tipografinë e fushatës.", "Egonisi", "Arti", "low", "done", 8],
    ];
    const offset = days => new Date(Date.now() + days * 86400000).toISOString();
    return examples.reduce((list, [title, description, creator, assignee, priority, status, age, due], index) => {
      const id = "shembull-" + (index + 1);
      const fields = { title, description, creator, assignee, priority, status: status === "done" ? "todo" : status, dueDate: due ? offset(due).slice(0, 10) : "" };
      const created = mutate(list, { type: "create", id, fields }, offset(-age));
      if (status !== "done") return created.tasks;
      return mutate(created.tasks, { type: "move", id, status, revision: 1 }, offset(-age + 5)).tasks;
    }, []);
  }

  function readDemo() {
    try {
      const saved = JSON.parse(readStorage(demoKey));
      if (Array.isArray(saved)) return saved;
    } catch { /* Start with a fresh demonstration if local data is unreadable. */ }
    return sampleTasks();
  }

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function syncStatus(state, label, disabled = false) {
    $("sync").dataset.state = state;
    $("sync-label").textContent = label;
    $("sync").disabled = disabled;
  }

  function notice(text) {
    $("notice").textContent = text;
    $("notice").hidden = !text;
  }

  function toast(message, error = false) {
    const el = $("toast");
    clearTimeout(toastTimer);
    el.hidden = false;
    el.toggleAttribute("data-error", error);
    el.textContent = message;
    toastTimer = setTimeout(() => { el.hidden = true; }, error ? 6500 : 2800);
  }

  function normalize(text) {
    return text.toLocaleLowerCase("sq").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  }

  function matches(task, completion = task) {
    const query = normalize($("search").value.trim());
    const assignee = $("person-filter").value;
    const rank = $("priority-filter").value;
    const searchable = normalize([completion.title, task.description, task.creator, completion.assignee].join(" "));
    return (!assignee || completion.assignee === assignee) && (!rank || completion.priority === rank) && searchable.includes(query);
  }

  function taskCard(task, flashId) {
    const created = `<span>${icon("calendar")} Krijuar ${time(task.createdAt)}</span>`;
    const due = task.dueDate ? `<span>${icon("calendar")} Afati <time datetime="${escape(task.dueDate)}">${escape(dueFormat.format(new Date(task.dueDate)))}</time></span>` : "";
    const completed = `<span class="complete">${icon("check")} Përfunduar ${task.completedAt ? time(task.completedAt) : ""}</span>`;
    const action = task.status === "todo" ? ["doing", "Fillo detyrën", "arrow"] :
      task.status === "doing" ? ["done", "Përfundo detyrën", "check"] : ["todo", "Rihap detyrën", "back"];
    const actionLabel = `${action[1]} · ${task.title}`;
    const finishClass = action[0] === "done" ? " finish" : "";
    return `<article class="task${task.id === flashId ? " flash" : ""}" draggable="true" data-id="${escape(task.id)}">
      <div class="task-body">
        <button type="button" class="task-open" data-edit="${escape(task.id)}" aria-label="Hap detyrën · ${escape(task.title)}"></button>
        <div class="task-top">${priority(task.priority)}${icon("arrow")}</div>
        <h3>${escape(task.title)}</h3>
        ${task.description ? `<p class="task-description">${escape(task.description)}</p>` : ""}
        <div class="task-dates">${created}${task.status === "done" ? completed : due}</div>
      </div>
      <footer class="task-footer">${avatar(task.assignee)}
        <div class="task-actions">
          <button type="button" class="icon-button${finishClass}" data-move="${action[0]}" aria-label="${escape(actionLabel)}" title="${action[1]}">${icon(action[2])}</button>
        </div>
      </footer>
    </article>`;
  }

  function renderBoard(flashId) {
    const visible = tasks.filter(task => matches(task));
    const filterActive = Boolean($("search").value.trim() || $("person-filter").value || $("priority-filter").value);
    const weight = { high: 0, normal: 1, low: 2 };
    board.innerHTML = Object.entries(statuses).map(([key, name]) => {
      const list = visible.filter(task => task.status === key);
      list.sort((a, b) => key === "done" ? b.completedAt.localeCompare(a.completedAt) :
        weight[a.priority] - weight[b.priority] || b.createdAt.localeCompare(a.createdAt));
      const add = key !== "done" ? `<button type="button" class="icon-button" data-add="${key}" title="Shto detyrë" aria-label="Shto detyrë te ${name}">${icon("plus")}</button>` : "";
      const empty = filterActive ? "Asnjë detyrë me këta filtra." :
        key === "done" ? "Asnjë detyrë e përfunduar." : key === "doing" ? "Asnjë detyrë në punë." :
          '<button type="button" data-add="todo">Krijo një detyrë</button>';
      return `<section class="lane" data-status="${key}" aria-labelledby="lane-${key}">
        <header class="lane-header"><span class="lane-symbol">${icon(key)}</span>
          <h2 id="lane-${key}">${name}</h2><span class="lane-count">${list.length}</span>${add}
        </header>
        <div class="lane-tasks">${list.length ? list.map(task => taskCard(task, flashId)).join("") : `<div class="empty-lane">${empty}</div>`}</div>
      </section>`;
    }).join("");
    return visible.length === 1 ? "1 detyrë" : `${visible.length} detyra`;
  }

  function renderHistory() {
    const entries = tasks.flatMap(task => task.completions
      .filter(entry => matches(task, entry))
      .map(entry => ({ task, entry })))
      .sort((a, b) => b.entry.at.localeCompare(a.entry.at));
    const head = '<div class="history-head" aria-hidden="true"><span>Detyra</span><span>Dizajneri</span><span>Prioriteti</span><span>Krijuar</span><span>Përfunduar</span></div>';
    const rows = entries.map(({ task, entry }) => `<article class="history-row">
      <button type="button" class="history-title" data-edit="${escape(task.id)}">${escape(entry.title)}</button>
      ${avatar(entry.assignee)}${priority(entry.priority)}
      ${time(task.createdAt, fullFormat, "Krijuar")}${time(entry.at, fullFormat, "Përfunduar")}
    </article>`).join("");
    history.innerHTML = rows ? head + rows :
      `<div class="history-empty">${icon("history")}<p>${tasks.some(task => task.completions.length) ?
        "Asnjë përfundim me këta filtra." : "Detyrat shfaqen këtu sapo të përfundohen."}</p></div>`;
    return entries.length === 1 ? "1 përfundim" : `${entries.length} përfundime`;
  }

  function render(flashId = "") {
    if (!ready) return;
    const active = document.activeElement;
    const focusedTask = active?.closest("#board, #history") && (active.dataset.edit || active.closest("[data-id]")?.dataset.id);
    $("result-count").textContent = view === "board" ? renderBoard(flashId) : renderHistory();
    if (focusedTask) focusTask(focusedTask);
  }

  function focusTask(id) {
    const visible = view === "board" ? board : history;
    const button = Array.from(visible.querySelectorAll("[data-edit]")).find(item => item.dataset.edit === id);
    (button || $("new-task")).focus({ preventScroll: true });
  }

  function animateIn(element) {
    element.classList.remove("appear");
    requestAnimationFrame(() => element.classList.add("appear"));
  }

  function setView(next, animate = true) {
    view = next;
    const isBoard = next === "board";
    $("page-title").textContent = isBoard ? "Tabela e detyrave" : "Historiku i përfundimeve";
    $("breadcrumb-page").textContent = isBoard ? "Tabela" : "Historiku";
    const today = todayFormat.format(new Date());
    $("subtitle").textContent = isBoard ? today.charAt(0).toUpperCase() + today.slice(1) : "Përfundimet më të fundit shfaqen në krye.";
    document.querySelectorAll("[data-view]").forEach(button => {
      if (button.dataset.view === next) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    board.hidden = !isBoard;
    history.hidden = isBoard;
    render();
    if (animate && ready) animateIn(isBoard ? board : history);
  }

  function setAssignee(name) {
    $("person-filter").value = name;
    document.querySelectorAll("[data-person]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.person === name));
    });
    render();
  }

  function reflectReady() {
    $("content").hidden = !ready;
    $("new-task").disabled = !ready;
    $("sign-out").hidden = demo || !token;
    if (ready) {
      $("access").hidden = true;
      render();
    }
  }

  function showAccess(mode, message) {
    ready = false;
    reflectReady();
    $("access").hidden = false;
    $("access-form").hidden = mode !== "password";
    $("demo-link").hidden = mode !== "setup";
    $("access-title").textContent = { setup: "Tabela ende s’është lidhur", password: "Hyr në tabelën e ekipit", error: "Tabela s’u hap" }[mode];
    $("access-text").textContent = message;
  }

  async function request(path, options = {}) {
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    if (options.body) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(api + path, { ...options, headers, cache: "no-store", signal: AbortSignal.timeout(15000) });
    } catch {
      throw new Error("Lidhja me tabelën dështoi. Provo sërish.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "Tabela s’mund të përditësohej. Provo sërish.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function signOut(message = "Shkruaj fjalëkalimin e përbashkët për të hapur tabelën.") {
    token = "";
    tasks = [];
    board.replaceChildren();
    history.replaceChildren();
    form.reset();
    draft = null;
    if (editor.open) editor.close();
    saveStorage(sessionKey, "");
    $("password").value = "";
    notice("");
    syncStatus("locked", "Qasje e mbrojtur", true);
    showAccess("password", message);
  }

  async function refresh(showFeedback = false) {
    if (demo || fetching || saving || dragged) return;
    fetching = true;
    const activeToken = token;
    if (!ready) syncStatus("loading", "Duke u hapur", true);
    try {
      const result = await request("/tasks");
      if (token !== activeToken) return;
      if (!Array.isArray(result.tasks)) throw new Error("Përgjigjja e tabelës është e pavlefshme.");
      const opening = !ready;
      const changed = JSON.stringify(tasks) !== JSON.stringify(result.tasks);
      tasks = result.tasks;
      ready = true;
      notice("");
      syncStatus("live", "E sinkronizuar");
      if (opening) {
        reflectReady();
        animateIn($("content"));
      } else if (changed) {
        render();
      }
      if (showFeedback) toast("Tabela u rifreskua.");
    } catch (error) {
      if (token !== activeToken) return;
      if (error.status === 401) {
        signOut();
      } else {
        syncStatus("error", "Rifresko tabelën");
        if (ready) notice(error.message);
        else showAccess("error", error.message);
      }
    } finally {
      fetching = false;
    }
  }

  function openEditor(status = "todo", task = null) {
    if (!ready || saving) return;
    form.reset();
    draft = { id: task?.id || newId(), task };
    $("editor-title").textContent = task ? "Detajet e detyrës" : "Detyrë e re";
    $("editor-meta").textContent = task ?
      [`Krijuar më ${fullFormat.format(new Date(task.createdAt))} nga ${task.creator}`,
        task.completedAt && `Përfunduar më ${fullFormat.format(new Date(task.completedAt))}`].filter(Boolean).join("\n") : "";
    $("form-error").hidden = true;
    $("save-task").textContent = task ? "Ruaj ndryshimet" : "Krijo detyrën";
    form.elements.creator.disabled = Boolean(task);
    const previousCreator = readStorage(lastCreatorKey);
    form.elements.creator.value = task?.creator || (creators.includes(previousCreator) ? previousCreator : "");
    form.elements.assignee.value = task?.assignee || $("person-filter").value;
    form.elements.priority.value = task?.priority || "normal";
    form.elements.status.value = task?.status || status;
    form.elements.title.value = task?.title || "";
    form.elements.description.value = task?.description || "";
    form.elements.dueDate.value = task?.dueDate || "";
    editor.showModal();
    form.elements.title.focus();
  }

  async function save(operation, message) {
    if (!ready || saving || fetching) throw new Error("Tabela po rifreskohet. Provo pas pak.");
    saving = true;
    try {
      if (demo) {
        const next = mutate(tasks, operation).tasks;
        if (!saveStorage(demoKey, JSON.stringify(next))) notice("Kjo pajisje s’i ruan ndryshimet e demonstrimit pas mbylljes së faqes.");
        tasks = next;
      } else {
        syncStatus("loading", "Duke ruajtur", true);
        const result = await request("/tasks", { method: "POST", body: JSON.stringify(operation) });
        tasks = result.tasks;
        notice("");
        syncStatus("live", "E sinkronizuar");
      }
      render(operation.id);
      toast(message);
    } catch (error) {
      if (!demo) syncStatus("error", "Rifresko tabelën");
      throw error;
    } finally {
      saving = false;
    }
  }

  async function move(id, status, keyboard = false) {
    const task = tasks.find(item => item.id === id);
    if (!task || task.status === status || saving) return;
    const message = status === "done" ? "Detyra u përfundua." :
      task.status === "done" ? "Detyra u rihap." : `Detyra kaloi te «${statuses[status]}».`;
    try {
      await save({ type: "move", id, status, revision: task.revision }, message);
      if (keyboard) focusTask(id);
    } catch (error) {
      if (error.status === 401) signOut("Seanca mbaroi. Shkruaj fjalëkalimin për të hyrë përsëri.");
      toast(error.message, true);
    }
  }

  form.elements.creator.innerHTML = options(creators, "Zgjidh krijuesin");
  form.elements.assignee.innerHTML = options(assignees, "Zgjidh dizajnerin");
  form.elements.priority.innerHTML = options(priorities);
  form.elements.status.innerHTML = options(statuses);

  document.querySelector(".navigation").addEventListener("click", event => {
    const button = event.target.closest("[data-view]");
    if (button && button.dataset.view !== view) setView(button.dataset.view);
  });
  document.querySelector(".designers").addEventListener("click", event => {
    const button = event.target.closest("[data-person]");
    if (button && ready) setAssignee(button.getAttribute("aria-pressed") === "true" ? "" : button.dataset.person);
  });
  $("person-filter").addEventListener("change", event => setAssignee(event.target.value));
  $("priority-filter").addEventListener("change", () => render());
  $("search").addEventListener("input", () => render());
  $("sync").addEventListener("click", () => refresh(true));
  $("sign-out").addEventListener("click", () => { if (!saving) signOut(); });
  $("new-task").addEventListener("click", () => openEditor());

  $("content").addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.edit) {
      const task = tasks.find(item => item.id === button.dataset.edit);
      if (task) openEditor(task.status, task);
    } else if (button.dataset.add) {
      openEditor(button.dataset.add);
    } else if (button.dataset.move) {
      move(button.closest("[data-id]").dataset.id, button.dataset.move, event.detail === 0);
    }
  });

  board.addEventListener("dragstart", event => {
    const card = event.target.closest("[data-id]");
    if (!card || saving || fetching) return event.preventDefault();
    dragged = card.dataset.id;
    event.dataTransfer.setData("text/plain", dragged);
    event.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  board.addEventListener("dragover", event => {
    const lane = event.target.closest("[data-status]");
    if (!dragged || !lane) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    board.querySelectorAll(".drop-target").forEach(item => { if (item !== lane) item.classList.remove("drop-target"); });
    lane.classList.add("drop-target");
  });
  board.addEventListener("dragleave", event => {
    const lane = event.target.closest("[data-status]");
    if (lane && !lane.contains(event.relatedTarget)) lane.classList.remove("drop-target");
  });
  function stopDrag() {
    dragged = "";
    board.querySelectorAll(".drop-target, .dragging").forEach(item => item.classList.remove("drop-target", "dragging"));
  }
  board.addEventListener("dragend", stopDrag);
  board.addEventListener("drop", event => {
    const lane = event.target.closest("[data-status]");
    if (!dragged || !lane) return;
    event.preventDefault();
    const id = dragged;
    stopDrag();
    move(id, lane.dataset.status);
  });

  editor.addEventListener("click", event => {
    if (event.target.closest("[data-close]") && !saving) editor.close();
  });
  editor.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!draft || saving) return;
    const { id, task } = draft;
    const fields = Object.fromEntries(new FormData(form));
    const operation = task ? { type: "edit", id, revision: task.revision, fields } : { type: "create", id, fields };
    $("save-task").disabled = true;
    $("form-error").hidden = true;
    try {
      await save(operation, task ? "Ndryshimet u ruajtën." : "Detyra u krijua.");
      if (!task) saveStorage(lastCreatorKey, fields.creator);
      editor.close();
      focusTask(id);
    } catch (error) {
      if (error.status === 401) {
        signOut("Seanca mbaroi. Shkruaj fjalëkalimin për të hyrë përsëri.");
      } else {
        $("form-error").textContent = error.message;
        $("form-error").hidden = false;
      }
    } finally {
      $("save-task").disabled = false;
    }
  });

  $("access-form").addEventListener("submit", async event => {
    event.preventDefault();
    const submit = event.target.querySelector("button");
    const values = new FormData(event.target);
    submit.disabled = true;
    try {
      const result = await request("/session", { method: "POST", body: JSON.stringify({ password: values.get("password") }) });
      if (typeof result.token !== "string") throw new Error("Lidhja me tabelën është e pavlefshme.");
      token = result.token;
      saveStorage(sessionKey, values.has("remember") ? token : "");
      $("password").value = "";
      await refresh();
    } catch (error) {
      $("access-text").textContent = error.message;
      $("password").focus();
    } finally {
      submit.disabled = false;
    }
  });

  setView("board", false);
  if (demo) {
    tasks = readDemo();
    ready = true;
    syncStatus("demo", "Demonstrim", true);
    notice("Detyrat shembull dhe ndryshimet ruhen vetëm në këtë shfletues.");
    reflectReady();
    animateIn($("content"));
    window.addEventListener("storage", event => {
      if (event.key !== demoKey) return;
      tasks = readDemo();
      render();
    });
  } else if (api) {
    refresh();
    window.setInterval(() => { if (!document.hidden && ready) refresh(); }, 30000);
    window.addEventListener("focus", () => { if (ready) refresh(); });
  } else {
    syncStatus("error", "Pa lidhje", true);
    showAccess("setup", "Lidh shërbimin e përbashkët për të hapur tabelën e ekipit.");
  }
})();
