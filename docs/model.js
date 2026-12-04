(() => {
  const creators = Object.freeze(["Arti", "Egonisi", "Anjesa", "Agoni", "Loci"]);
  const assignees = Object.freeze(["Arti", "Egonisi"]);
  const priorities = Object.freeze({ high: "I lartë", normal: "Mesatar", low: "I ulët" });
  const statuses = Object.freeze({ todo: "Për të bërë", doing: "Në punë", done: "Përfunduar" });

  class TaskError extends Error {
    constructor(message, status = 400) {
      super(message);
      this.status = status;
    }
  }

  function validDate(value) {
    if (value === "") return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
    const date = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }

  function fields(input) {
    if (!input || typeof input.title !== "string" || typeof input.description !== "string") {
      throw new TaskError("Kontrollo titullin dhe përshkrimin.");
    }
    const title = input.title.trim();
    const description = input.description.trim();
    if (!title || title.length > 100 || description.length > 2000 ||
        !assignees.includes(input.assignee) || !Object.hasOwn(priorities, input.priority) ||
        !Object.hasOwn(statuses, input.status) || !validDate(input.dueDate)) {
      throw new TaskError("Kontrollo titullin, personin, prioritetin dhe afatin.");
    }
    return {
      title, description, assignee: input.assignee, priority: input.priority,
      status: input.status, dueDate: input.dueDate,
    };
  }

  function complete(task, now) {
    const { title, assignee, priority } = task;
    return {
      ...task,
      completedAt: now,
      completions: [...task.completions, { at: now, title, assignee, priority }],
    };
  }

  function mutate(tasks, operation, now = new Date().toISOString()) {
    if (!operation || typeof operation.id !== "string" || !/^[a-z0-9-]{1,45}$/.test(operation.id)) {
      throw new TaskError("Kërkesa për detyrën është e pavlefshme.");
    }
    const current = tasks.find(task => task.id === operation.id);
    if (operation.type === "create") {
      if (current) return { tasks, changed: false, task: current };
      if (!creators.includes(operation.fields?.creator)) throw new TaskError("Zgjidh kush e krijoi detyrën.");
      let task = {
        ...fields(operation.fields), id: operation.id, creator: operation.fields.creator,
        createdAt: now, completedAt: null, completions: [], revision: 1,
      };
      if (task.status === "done") task = complete(task, now);
      return { tasks: [...tasks, task], changed: true, task };
    }

    if (!current) throw new TaskError("Detyra nuk u gjet. Rifresko tabelën.", 404);
    if (current.revision !== operation.revision) {
      throw new TaskError("Dikush e ka ndryshuar detyrën. Rifresko tabelën dhe provo sërish.", 409);
    }
    let next;
    if (operation.type === "edit") {
      next = { ...current, ...fields(operation.fields) };
    } else if (operation.type === "move" && Object.hasOwn(statuses, operation.status)) {
      if (operation.status === current.status) return { tasks, changed: false, task: current };
      next = { ...current, status: operation.status };
    } else {
      throw new TaskError("Veprimi për detyrën është i pavlefshëm.");
    }
    if (next.status === "done" && current.status !== "done") next = complete(next, now);
    if (next.status !== "done") next.completedAt = null;
    next.revision += 1;
    return { tasks: tasks.map(task => task.id === next.id ? next : task), changed: true, task: next };
  }

  globalThis.SunaModel = Object.freeze({ creators, assignees, priorities, statuses, mutate, TaskError });
})();
