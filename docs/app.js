(() => {
  "use strict";

  const {
    creators, assignees, priorities, statuses, attachmentLimits, attachmentLink, attachmentPhoto,
  } = window.SunaModel;
  const store = window.SunaStorage;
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
  const photoFiles = new Map();
  const coverUrls = new Set();
  const coverObserver = "IntersectionObserver" in window ? new IntersectionObserver((entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (target.isConnected) loadTaskCover(target);
    }
  }, { rootMargin: "80px 0px" }) : null;
  let tasks = [];
  let token = readStorage(sessionKey);
  let view = "board";
  let ready = false;
  let fetching = false;
  let saving = false;
  let dragged = "";
  let draft = null;
  let photoPreview = null;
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

  function statusButton(task, status, label, symbol) {
    const classes = status === "done" ? "status-action finish" : "status-action";
    return `<button type="button" class="${classes}" data-move="${status}" aria-label="${escape(label + " · " + task.title)}">${icon(symbol)}<span>${label}</span></button>`;
  }

  function taskCover(task) {
    const photos = (task.attachments || []).filter(item => item.kind === "image");
    if (!photos.length) return "";
    const more = photos.length - 1;
    return `<button type="button" class="task-photo" data-edit="${escape(task.id)}" data-photo-id="${escape(photos[0].id)}"
        aria-label="${escape("View photo · " + task.title)}">
      <span class="task-photo-placeholder">${icon("photo")} View photo</span>
      <img alt="" draggable="false" decoding="async" hidden>
      ${more ? `<span class="task-photo-count" aria-hidden="true">+${more}</span>` : ""}
    </button>`;
  }

  function photoFile(taskId, photoId) {
    const key = taskId + "/" + photoId;
    let file = photoFiles.get(key);
    if (file) return file;
    file = store.photo(token, taskId, photoId);
    photoFiles.set(key, file);
    if (photoFiles.size > 6) photoFiles.delete(photoFiles.keys().next().value);
    file.catch(() => { if (photoFiles.get(key) === file) photoFiles.delete(key); });
    return file;
  }

  function releaseTaskCovers() {
    coverObserver?.disconnect();
    for (const url of coverUrls) URL.revokeObjectURL(url);
    coverUrls.clear();
  }

  async function loadTaskCover(button) {
    try {
      const file = await photoFile(button.dataset.edit, button.dataset.photoId);
      if (!button.isConnected || !token) return;
      const url = URL.createObjectURL(file);
      coverUrls.add(url);
      const image = button.querySelector("img");
      image.addEventListener("load", () => { image.hidden = false; }, { once: true });
      image.addEventListener("error", () => {
        URL.revokeObjectURL(url);
        coverUrls.delete(url);
      }, { once: true });
      image.src = url;
    } catch { /* The View photo button remains available if the preview fails. */ }
  }

  function taskCard(task, flashId) {
    const created = `<span>${icon("calendar")} Created ${time(task.createdAt)}</span>`;
    const due = task.dueDate ? `<span>${icon("calendar")} Due <time datetime="${escape(task.dueDate)}">${escape(formatDate(new Date(task.dueDate), "due"))}</time></span>` : "";
    const completed = `<span class="complete">${icon("check")} Completed ${task.completedAt ? time(task.completedAt) : ""}</span>`;
    const count = task.attachments?.length || 0;
    const attached = count ? `<span>${icon("paperclip")} ${count} ${count === 1 ? "attachment" : "attachments"}</span>` : "";
    const start = task.status === "todo" ? statusButton(task, "doing", "Start", "arrow") : "";
    const finish = task.status === "done" ? statusButton(task, "todo", "Reopen", "back") :
      statusButton(task, "done", "Mark done", "check");
    return `<article class="task${task.id === flashId ? " flash" : ""}" draggable="true" data-id="${escape(task.id)}">
      <div class="task-body">
        <button type="button" class="task-open" data-edit="${escape(task.id)}" aria-label="Open task · ${escape(task.title)}"></button>
        <div class="task-top">${priority(task.priority)}${icon("arrow")}</div>
        <h3>${escape(task.title)}</h3>
        ${task.description ? `<p class="task-description">${escape(task.description)}</p>` : ""}
        <div class="task-dates">${created}${task.status === "done" ? completed : due}${attached}</div>
      </div>
      ${taskCover(task)}
      <footer class="task-footer">
        <div class="task-owner">${avatar(task.assignee)}${claimPicker(task)}</div>
        <div class="task-actions">
          ${start}${finish}
        </div>
      </footer>
    </article>`;
  }

  function renderBoard(flashId) {
    releaseTaskCovers();
    const onBoard = tasks.filter(task => !task.archivedAt);
    const visible = onBoard.filter(task => matches(task));
    const clear = onBoard.some(task => task.status === "done") ?
      '<button type="button" class="button secondary done-clear" data-clear-done title="Clear completed cards from the board and keep them in History">Clear Done</button>' : "";
    const filterActive = Boolean($("search").value.trim() || $("person-filter").value || $("priority-filter").value);
    const weight = { high: 0, normal: 1, low: 2 };
    board.innerHTML = Object.entries(statuses).map(([key, name]) => {
      const list = visible.filter(task => task.status === key);
      boardSwitch.querySelector(`[data-lane="${key}"] span`).textContent = list.length;
      list.sort((a, b) => key === "done" ? b.completedAt.localeCompare(a.completedAt) :
        weight[a.priority] - weight[b.priority] || b.createdAt.localeCompare(a.createdAt));
      const action = key === "done" ? clear :
        `<button type="button" class="icon-button" data-add="${key}" title="Add task" aria-label="Add task to ${name}">${icon("plus")}</button>`;
      const empty = filterActive ? "No tasks match these filters." :
        key === "done" ? "No completed tasks on the board." : key === "doing" ? "No tasks in progress." :
          '<button type="button" data-add="todo">Create a task</button>';
      return `<section class="lane" data-status="${key}" aria-labelledby="lane-${key}">
        <header class="lane-header"><span class="lane-symbol">${icon(key)}</span>
          <h2 id="lane-${key}">${name}</h2><span class="lane-count">${list.length}</span>${action}
        </header>
        <div class="lane-tasks">${list.length ? list.map(task => taskCard(task, flashId)).join("") : `<div class="empty-lane">${empty}</div>`}</div>
      </section>`;
    }).join("");
    for (const cover of board.querySelectorAll(".task-photo")) {
      if (coverObserver) coverObserver.observe(cover);
      else loadTaskCover(cover);
    }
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
        "No completed tasks match these filters." : "Tasks appear here automatically when you mark them done."}</p></div>`;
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
    $("sign-out").hidden = !token;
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
    $("access-title").textContent = { password: "Sign in to the team board", error: "Couldn’t open the board" }[mode];
    $("access-text").textContent = message;
  }

  function signOut(message = "Enter the team password to open the shared board.") {
    token = "";
    tasks = [];
    releaseTaskCovers();
    photoFiles.clear();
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
    if (fetching || saving || dragged || !token) return false;
    fetching = true;
    const activeToken = token;
    if (!ready) syncStatus("loading", "Loading", true);
    try {
      const result = await store.read(activeToken);
      if (token !== activeToken) return false;
      if (typeof result.token === "string") {
        token = result.token;
        saveStorage(sessionKey, token);
      }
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

  function attachmentError(message) {
    $("attachment-error").textContent = message;
    $("attachment-error").hidden = !message;
  }

  function renderAttachments() {
    const list = $("attachment-list");
    list.innerHTML = draft.attachments.map(item => {
      const isLink = item.kind === "link";
      const label = isLink ? item.url : item.name;
      const content = isLink ?
        `<a class="attachment-item" href="${escape(attachmentLink(item.id, item.url).url)}" target="_blank" rel="noopener noreferrer">${icon("link")}<span>${escape(label)}</span></a>` :
        `<button type="button" class="attachment-item" data-preview="${escape(item.id)}">${icon("photo")}<span>${escape(label)}</span></button>`;
      return `<li>${content}<button type="button" class="icon-button" data-remove="${escape(item.id)}" aria-label="Remove ${escape(label)}">${icon("close")}</button></li>`;
    }).join("");
    list.hidden = draft.attachments.length === 0;
  }

  function addLink() {
    const input = $("attachment-url");
    if (!draft || saving || !input.value.trim()) return true;
    try {
      if (draft.attachments.length >= attachmentLimits.count) throw new Error("Add up to five attachments per task.");
      const link = attachmentLink(newId(), input.value);
      if (draft.attachments.some(item => item.kind === "link" && item.url === link.url)) throw new Error("This link is already attached.");
      draft.attachments.push(link);
      input.value = "";
      attachmentError("");
      renderAttachments();
      return true;
    } catch (error) {
      attachmentError(error.message);
      input.focus();
      return false;
    }
  }

  async function addPhotos(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (!draft || saving || !files.length || draft.preparingPhotos) return;
    const activeDraft = draft;
    activeDraft.preparingPhotos = true;
    $("choose-photos").disabled = true;
    try {
      const bytes = [...activeDraft.photos.values(), ...files].reduce((total, file) => total + file.size, 0);
      if (bytes > attachmentLimits.uploadBytes) throw new Error("Upload up to 16 MB of photos at a time.");
      const images = await Promise.all(files.map(file => attachmentPhoto(newId(), file)));
      if (draft !== activeDraft) return;
      if (draft.attachments.length + images.length > attachmentLimits.count) throw new Error("Add up to five attachments per task.");
      images.forEach((image, index) => draft.photos.set(image.id, files[index]));
      draft.attachments.push(...images);
      attachmentError("");
      renderAttachments();
      if (!photoPreview) previewPhoto(images[0].id, false);
    } catch (error) {
      if (draft === activeDraft) attachmentError(error.message);
    } finally {
      activeDraft.preparingPhotos = false;
      if (draft === activeDraft) $("choose-photos").disabled = false;
    }
  }

  function closePhoto() {
    if (photoPreview?.url) URL.revokeObjectURL(photoPreview.url);
    photoPreview = null;
    $("photo-preview").hidden = true;
    $("photo-image").hidden = true;
    $("photo-image").removeAttribute("src");
    $("photo-download").hidden = true;
    $("photo-download").removeAttribute("href");
  }

  async function previewPhoto(id, jump = true) {
    const image = draft.attachments.find(item => item.kind === "image" && item.id === id);
    if (!image) return;
    closePhoto();
    const preview = { id, url: "", jump };
    photoPreview = preview;
    $("photo-preview").hidden = false;
    $("photo-status").textContent = "Loading photo…";
    try {
      const blob = draft.photos.get(id) || await photoFile(draft.id, id);
      if (photoPreview !== preview) return;
      preview.url = URL.createObjectURL(new Blob([blob], { type: image.contentType }));
      $("photo-status").textContent = image.name;
      const download = $("photo-download");
      download.href = preview.url;
      download.download = image.name;
      download.hidden = false;
      const picture = $("photo-image");
      picture.alt = image.name;
      picture.src = preview.url;
      picture.hidden = false;
      if (jump) $("photo-preview").scrollIntoView({ block: "nearest" });
    } catch (error) {
      if (photoPreview !== preview) return;
      if (error.status === 401) signOut(error.message);
      else $("photo-status").textContent = error.message;
    }
  }

  function openEditor(status = "todo", task = null, photoId = "") {
    if (!ready || saving) return;
    form.reset();
    draft = { id: task?.id || newId(), task, attachments: [...(task?.attachments || [])], photos: new Map() };
    $("editor-title").textContent = task ? "Task details" : "New task";
    $("editor-meta").textContent = task ?
      [`Created on ${formatDate(new Date(task.createdAt), "full")} by ${task.creator}`,
        task.completedAt && `Completed on ${formatDate(new Date(task.completedAt), "full")}`,
        task.archivedAt && "Cleared from the board"].filter(Boolean).join("\n") : "";
    $("form-error").hidden = true;
    $("save-task").textContent = task ? "Save changes" : "Create task";
    $("finish-task").hidden = !task || task.status === "done";
    $("attachment-url").value = "";
    $("attachment-photos").value = "";
    $("choose-photos").disabled = false;
    attachmentError("");
    closePhoto();
    renderAttachments();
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
    const firstPhoto = photoId || draft.attachments.find(item => item.kind === "image")?.id;
    if (firstPhoto) previewPhoto(firstPhoto, Boolean(photoId));
  }

  async function save(operation, message, photos) {
    if (!ready || saving || fetching) throw new Error("The board is syncing. Try again in a moment.");
    saving = true;
    try {
      syncStatus("loading", photos?.size ? "Uploading photos" : "Saving", true);
      tasks = await store.save(token, operation, photos);
      notice("");
      syncStatus("live", "Synced");
      render(operation.id);
      toast(message);
    } catch (error) {
      syncStatus("error", "Retry sync");
      throw error;
    } finally {
      saving = false;
    }
  }

  async function move(id, status, keyboard = false) {
    const task = tasks.find(item => item.id === id);
    if (!task || task.status === status || saving) return;
    const message = status === "done" ? "Task marked done and added to History." :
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

  async function clearDone(button) {
    if (saving) return;
    const completed = tasks.filter(task => task.status === "done" && !task.archivedAt);
    const through = completed.reduce((latest, task) => task.completedAt > latest ? task.completedAt : latest, "");
    if (!through) return;
    const hadFocus = document.activeElement === button;
    button.disabled = true;
    try {
      await save({ type: "clearDone", through }, "Done cleared. Completed tasks are in History.");
      if (hadFocus) {
        const doneTab = boardSwitch.querySelector('[data-lane="done"]');
        (doneTab.getClientRects().length ? doneTab : document.querySelector('[data-view="history"]')).focus({ preventScroll: true });
      }
    } catch (error) {
      if (error.status === 401) signOut(error.message);
      toast(error.message, true);
    } finally {
      button.disabled = false;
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
      if (task) openEditor(task.status, task, button.dataset.photoId);
    } else if (button.dataset.add) {
      openEditor(button.dataset.add);
    } else if (button.dataset.move) {
      move(button.closest("[data-id]").dataset.id, button.dataset.move, event.detail === 0);
    } else if (button.dataset.claim) {
      claim(button.closest("[data-id]").dataset.id, button.dataset.claim);
    } else if (button.hasAttribute("data-clear-done")) {
      clearDone(button);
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

  $("choose-photos").addEventListener("click", () => $("attachment-photos").click());
  $("attachment-photos").addEventListener("change", addPhotos);
  $("add-link").addEventListener("click", addLink);
  $("attachment-url").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      addLink();
    }
  });
  $("close-photo").addEventListener("click", closePhoto);
  $("photo-image").addEventListener("load", () => {
    if (photoPreview?.jump) $("photo-preview").scrollIntoView({ block: "nearest" });
  });
  $("photo-image").addEventListener("error", () => {
    if (!photoPreview) return;
    $("photo-image").hidden = true;
    $("photo-status").textContent = "Preview unavailable. You can download the photo.";
  });
  $("attachment-list").addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !draft || saving) return;
    if (button.dataset.preview) {
      previewPhoto(button.dataset.preview);
      return;
    }
    const id = button.dataset.remove;
    if (!id) return;
    draft.attachments = draft.attachments.filter(item => item.id !== id);
    draft.photos.delete(id);
    if (photoPreview?.id === id) closePhoto();
    attachmentError("");
    renderAttachments();
    $("choose-photos").focus({ preventScroll: true });
  });
  editor.addEventListener("click", event => {
    if (event.target.closest("[data-close]") && !saving) editor.close();
  });
  editor.addEventListener("close", () => {
    if (editor.open) return;
    closePhoto();
    draft = null;
  });
  editor.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!draft || saving) return;
    if (draft.preparingPhotos) {
      attachmentError("Wait for the photos to finish loading.");
      return;
    }
    if (!addLink()) return;
    const { id, task, attachments, photos } = draft;
    const fields = Object.fromEntries(new FormData(form));
    if (event.submitter === $("finish-task")) fields.status = "done";
    fields.attachments = attachments;
    const operation = task ? { type: "edit", id, revision: task.revision, fields } : { type: "create", id, fields };
    const completed = fields.status === "done" && task?.status !== "done";
    $("save-task").disabled = true;
    $("finish-task").disabled = true;
    form.querySelector(".attachments").disabled = true;
    $("form-error").hidden = true;
    try {
      const message = completed ? "Task marked done and added to History." : task ? "Changes saved." : "Task created.";
      await save(operation, message, photos);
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
        $("form-error").scrollIntoView({ block: "nearest" });
      }
    } finally {
      $("save-task").disabled = false;
      $("finish-task").disabled = false;
      form.querySelector(".attachments").disabled = false;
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
      const remembered = saveStorage(sessionKey, token);
      if (await refresh() && !remembered) notice("This browser couldn’t keep you signed in.");
    } catch (error) {
      $("access-text").textContent = error.message;
      $("password").select();
    } finally {
      submit.disabled = false;
    }
  });

  setView("board", false);
  if (token) refresh();
  else signOut();
  window.setInterval(() => { if (!document.hidden && ready) refresh(); }, 30000);
  window.addEventListener("focus", () => { if (ready) refresh(); });
})();
