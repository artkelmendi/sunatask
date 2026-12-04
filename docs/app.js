(() => {
  "use strict";

  const { creators, assignees, priorities, statuses, mutate } = window.SunaModel;
  const store = window.SunaStorage;
  const demo = new URLSearchParams(location.search).get("demo") === "1" ||
    location.protocol === "file:" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const demoKey = "sunatask-demo-v1";
  const sessionKey = "sunatask-session-v2";
  const lastCreatorKey = "sunatask-creator";
  const $ = id => document.getElementById(id);
  const timeZone = "Europe/Tirane";
  const dateFormats = {
    today: new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long" }),
    day: new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" }),
    full: new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" }),
    due: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }),
  };
  const editor = $("editor");
  const form = $("task-form");
  const board = $("board");
  const boardSwitch = $("board-switch");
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
    if (!name) return '<span class="unassigned">Unassigned</span>';
    return `<span class="assignee"><span class="avatar ${escape(name.toLowerCase())}" aria-hidden="true">${escape(name[0])}</span>${escape(name)}</span>`;
  }

  function priority(value) {
    return `<span class="priority ${escape(value)}">${escape(priorities[value])}</span>`;
  }

  function formatDate(date, detail = "day") {
    return dateFormats[detail].format(date);
  }

  function time(value, detail = "day", label = "") {
    const date = new Date(value);
    const title = formatDate(date, "full");
    return `<time datetime="${escape(value)}" title="${escape(title)}" data-label="${label}">${escape(detail === "full" ? title : formatDate(date))}</time>`;
  }

  function options(values, placeholder) {
    const items = Array.isArray(values) ? values.map(value => [value, value]) : Object.entries(values);
    const empty = placeholder ? `<option value="">${placeholder}</option>` : "";
    return empty + items.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  }

  function sampleTasks() {
    const examples = [
      ["New collection artwork", "Prepare a cover, carousel, and story variants.", "Anjesa", "", "high", "todo", 3, 4],
      ["Instagram Story templates", "Design three templates for weekly announcements.", "Agoni", "Egonisi", "normal", "todo", 2, 6],
      ["Homepage banner", "Adapt the artwork for desktop and mobile.", "Loci", "Arti", "high", "doing", 4, 2],
      ["Ad formats", "Export square and vertical versions.", "Arti", "Egonisi", "normal", "doing", 3, 3],
      ["Store window graphics", "Prepare print-ready files for the retail team.", "Anjesa", "Egonisi", "normal", "done", 6],
      ["Reel covers", "Update the covers with the campaign type.", "Egonisi", "Arti", "low", "done", 8],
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
    return text.toLocaleLowerCase("en").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  }

  function matches(task, completion = task) {
    const query = normalize($("search").value.trim());
    const assignee = $("person-filter").value;
    const rank = $("priority-filter").value;
    const searchable = normalize([completion.title, task.description, task.creator, completion.assignee || "Unassigned"].join(" "));
    const assigneeMatches = !assignee || (assignee === "unassigned" ? !completion.assignee : completion.assignee === assignee);
    return assigneeMatches && (!rank || completion.priority === rank) && searchable.includes(query);
  }

  function claimPicker(task) {
    if (task.assignee || task.status === "done") return "";
    const names = assignees.map(name => `<button type="button" data-claim="${name}" aria-label="Claim as ${name}">${name}</button>`).join("");
    return `<details class="claim"><summary>Claim task</summary><div class="claim-options">${names}</div></details>`;
  }

  function taskCard(task, flashId) {
    const created = `<span>${icon("calendar")} Created ${time(task.createdAt)}</span>`;
    const due = task.dueDate ? `<span>${icon("calendar")} Due <time datetime="${escape(task.dueDate)}">${escape(formatDate(new Date(task.dueDate), "due"))}</time></span>` : "";
    const completed = `<span class="complete">${icon("check")} Completed ${task.completedAt ? time(task.completedAt) : ""}</span>`;
    const action = task.status === "todo" ? ["doing", "Start", "arrow"] :
      task.status === "doing" ? ["done", "Complete", "check"] : ["todo", "Reopen", "back"];
    const actionLabel = `${action[1]} · ${task.title}`;
    const finishClass = action[0] === "done" ? " finish" : "";
    return `<article class="task${task.id === flashId ? " flash" : ""}" draggable="true" data-id="${escape(task.id)}">
      <div class="task-body">
        <button type="button" class="task-open" data-edit="${escape(task.id)}" aria-label="Open task · ${escape(task.title)}"></button>
        <div class="task-top">${priority(task.priority)}${icon("arrow")}</div>
        <h3>${escape(task.title)}</h3>
        ${task.description ? `<p class="task-description">${escape(task.description)}</p>` : ""}
        <div class="task-dates">${created}${task.status === "done" ? completed : due}</div>
      </div>
      <footer class="task-footer">${avatar(task.assignee)}
        <div class="task-actions">
          ${claimPicker(task)}
          <button type="button" class="icon-button status-action${finishClass}" data-move="${action[0]}" aria-label="${escape(actionLabel)}" title="${action[1]}">${icon(action[2])}<span>${action[1]}</span></button>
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
      boardSwitch.querySelector(`[data-lane="${key}"] span`).textContent = list.length;
      list.sort((a, b) => key === "done" ? b.completedAt.localeCompare(a.completedAt) :
        weight[a.priority] - weight[b.priority] || b.createdAt.localeCompare(a.createdAt));
      const add = key !== "done" ? `<button type="button" class="icon-button" data-add="${key}" title="Add task" aria-label="Add task to ${name}">${icon("plus")}</button>` : "";
      const empty = filterActive ? "No tasks match these filters." :
        key === "done" ? "No completed tasks yet." : key === "doing" ? "No tasks in progress." :
          '<button type="button" data-add="todo">Create a task</button>';
      return `<section class="lane" data-status="${key}" aria-labelledby="lane-${key}">
        <header class="lane-header"><span class="lane-symbol">${icon(key)}</span>
          <h2 id="lane-${key}">${name}</h2><span class="lane-count">${list.length}</span>${add}
        </header>
        <div class="lane-tasks">${list.length ? list.map(task => taskCard(task, flashId)).join("") : `<div class="empty-lane">${empty}</div>`}</div>
      </section>`;
    }).join("");
    return visible.length === 1 ? "1 task" : `${visible.length} tasks`;
  }

  function renderHistory() {
    const entries = tasks.flatMap(task => task.completions
      .filter(entry => matches(task, entry))
      .map(entry => ({ task, entry })))
      .sort((a, b) => b.entry.at.localeCompare(a.entry.at));
    const head = '<div class="history-head" aria-hidden="true"><span>Task</span><span>Assignee</span><span>Priority</span><span>Created</span><span>Completed</span></div>';
    const rows = entries.map(({ task, entry }) => `<article class="history-row">
      <button type="button" class="history-title" data-edit="${escape(task.id)}">${escape(entry.title)}</button>
      ${avatar(entry.assignee)}${priority(entry.priority)}
      ${time(task.createdAt, "full", "Created")}${time(entry.at, "full", "Completed")}
    </article>`).join("");
    history.innerHTML = rows ? head + rows :
      `<div class="history-empty">${icon("history")}<p>${tasks.some(task => task.completions.length) ?
        "No completed tasks match these filters." : "Completed tasks appear here."}</p></div>`;
    return entries.length === 1 ? "1 completion" : `${entries.length} completions`;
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
    const button = Array.from(visible.querySelectorAll("[data-edit]")).find(item => item.dataset.edit === id && item.getClientRects().length);
    (button || $("new-task")).focus({ preventScroll: true });
  }

  function animateIn(element) {
    element.classList.remove("appear");
    requestAnimationFrame(() => element.classList.add("appear"));
  }

  function setView(next, animate = true) {
    view = next;
    const isBoard = next === "board";
    $("page-title").textContent = isBoard ? "Task board" : "Completion history";
    $("breadcrumb-page").textContent = isBoard ? "Board" : "History";
    $("subtitle").textContent = isBoard ? formatDate(new Date(), "today") : "Most recent completions first.";
    document.querySelectorAll("[data-view]").forEach(button => {
      if (button.dataset.view === next) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    board.hidden = !isBoard;
    boardSwitch.hidden = !isBoard;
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
    $("demo-link").hidden = false;
    $("access-title").textContent = { password: "Sign in to the team board", error: "Couldn’t open the board" }[mode];
    $("access-text").textContent = message;
  }

  function signOut(message = "Enter the team password to open the shared board.") {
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
    syncStatus("locked", "Locked", true);
    showAccess("password", message);
  }

  async function refresh(showFeedback = false) {
    if (demo || fetching || saving || dragged || !token) return false;
    fetching = true;
    const activeToken = token;
    if (!ready) syncStatus("loading", "Loading", true);
    try {
      const result = await store.read(activeToken);
      if (token !== activeToken) return false;
      const opening = !ready;
      const changed = JSON.stringify(tasks) !== JSON.stringify(result.tasks);
      tasks = result.tasks;
      ready = true;
      notice("");
      syncStatus("live", "Synced");
      if (opening) {
        reflectReady();
        animateIn($("content"));
      } else if (changed) {
        render();
      }
      if (showFeedback) toast("Board refreshed.");
      return true;
    } catch (error) {
      if (token !== activeToken) return false;
      if (error.status === 401) {
        signOut(error.message);
      } else {
        syncStatus("error", "Retry sync");
        if (ready) notice(error.message);
        else showAccess("error", error.message);
      }
      return false;
    } finally {
      fetching = false;
    }
  }

  function openEditor(status = "todo", task = null) {
    if (!ready || saving) return;
    form.reset();
    draft = { id: task?.id || newId(), task };
    $("editor-title").textContent = task ? "Task details" : "New task";
    $("editor-meta").textContent = task ?
      [`Created on ${formatDate(new Date(task.createdAt), "full")} by ${task.creator}`,
        task.completedAt && `Completed on ${formatDate(new Date(task.completedAt), "full")}`].filter(Boolean).join("\n") : "";
    $("form-error").hidden = true;
    $("save-task").textContent = task ? "Save changes" : "Create task";
    form.elements.creator.disabled = Boolean(task);
    const previousCreator = readStorage(lastCreatorKey);
    form.elements.creator.value = task?.creator || (creators.includes(previousCreator) ? previousCreator : "");
    form.elements.assignee.value = task?.assignee || "";
    form.elements.priority.value = task?.priority || "normal";
    form.elements.status.value = task?.status || status;
    form.elements.title.value = task?.title || "";
    form.elements.description.value = task?.description || "";
    form.elements.dueDate.value = task?.dueDate || "";
    editor.showModal();
    form.elements.title.focus();
  }

  async function save(operation, message) {
    if (!ready || saving || fetching) throw new Error("The board is syncing. Try again in a moment.");
    saving = true;
    try {
      if (demo) {
        const next = mutate(tasks, operation).tasks;
        if (!saveStorage(demoKey, JSON.stringify(next))) notice("Demo changes will be lost when you close this page.");
        tasks = next;
      } else {
        syncStatus("loading", "Saving", true);
        tasks = await store.save(token, operation);
        notice("");
        syncStatus("live", "Synced");
      }
      render(operation.id);
      toast(message);
    } catch (error) {
      if (!demo) syncStatus("error", "Retry sync");
      throw error;
    } finally {
      saving = false;
    }
  }

  async function move(id, status, keyboard = false) {
    const task = tasks.find(item => item.id === id);
    if (!task || task.status === status || saving) return;
    const message = status === "done" ? "Task completed." :
      task.status === "done" ? "Task reopened." : `Moved to ${statuses[status]}.`;
    try {
      await save({ type: "move", id, status, revision: task.revision }, message);
      if (keyboard) focusTask(id);
    } catch (error) {
      if (error.status === 401) signOut(error.message);
      toast(error.message, true);
    }
  }

  async function claim(id, assignee) {
    const task = tasks.find(item => item.id === id);
    if (!task || task.assignee || saving) return;
    try {
      await save({ type: "claim", id, assignee, revision: task.revision }, `Assigned to ${assignee}.`);
    } catch (error) {
      if (error.status === 401) signOut(error.message);
      else if (error.status === 409) await refresh();
      toast(error.message, true);
    }
  }

  function setMobileStatus(status, animate = false) {
    board.dataset.mobileStatus = status;
    boardSwitch.querySelectorAll("[data-lane]").forEach(item => {
      item.setAttribute("aria-pressed", String(item.dataset.lane === status));
    });
    if (animate) animateIn(board);
  }

  form.elements.creator.innerHTML = options(creators, "Select a creator");
  form.elements.assignee.innerHTML = options(assignees, "Unassigned");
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
  boardSwitch.addEventListener("click", event => {
    const button = event.target.closest("[data-lane]");
    if (button && button.dataset.lane !== board.dataset.mobileStatus) setMobileStatus(button.dataset.lane, true);
  });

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
    } else if (button.dataset.claim) {
      claim(button.closest("[data-id]").dataset.id, button.dataset.claim);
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
      await save(operation, task ? "Changes saved." : "Task created.");
      if (!task) saveStorage(lastCreatorKey, fields.creator);
      if (view === "board") setMobileStatus(fields.status);
      editor.close();
      focusTask(id);
    } catch (error) {
      if (error.status === 401) {
        signOut(error.message);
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
      token = await store.signIn(values.get("password"));
      $("password").value = "";
      if (await refresh()) saveStorage(sessionKey, values.has("remember") ? token : "");
    } catch (error) {
      $("access-text").textContent = error.message;
      $("password").select();
    } finally {
      submit.disabled = false;
    }
  });

  setView("board", false);
  if (demo) {
    tasks = readDemo();
    ready = true;
    syncStatus("demo", "Demo", true);
    notice("Demo tasks and changes stay in this browser.");
    reflectReady();
    animateIn($("content"));
    window.addEventListener("storage", event => {
      if (event.key !== demoKey) return;
      tasks = readDemo();
      render();
    });
  } else {
    saveStorage("sunatask-team-key-v1", "");
    if (token) refresh();
    else signOut();
    window.setInterval(() => { if (!document.hidden && ready) refresh(); }, 30000);
    window.addEventListener("focus", () => { if (ready) refresh(); });
  }
})();
