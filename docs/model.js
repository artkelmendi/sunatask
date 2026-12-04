(() => {
  const creators = Object.freeze(["Arti", "Egonisi", "Anjesa", "Agoni", "Loci"]);
  const assignees = Object.freeze(["Arti", "Egonisi"]);
  const priorities = Object.freeze({ high: "High", normal: "Medium", low: "Low" });
  const statuses = Object.freeze({ todo: "To do", doing: "In progress", done: "Done" });
  const attachmentLimits = Object.freeze({ count: 5, photoBytes: 8 * 1024 * 1024, uploadBytes: 16 * 1024 * 1024 });
  const photoTypes = Object.freeze(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/heic"]);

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

  function validId(value) {
    return typeof value === "string" && /^[a-z0-9-]{1,45}$/.test(value);
  }

  function attachmentLink(id, value) {
    const supplied = typeof value === "string" ? value.trim() : "";
    try {
      if (!supplied || supplied.length > 2048) throw new Error();
      const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(supplied) ? supplied : "https://" + supplied);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href.length > 2048) throw new Error();
      return { id, kind: "link", url: url.href };
    } catch {
      throw new TaskError("Enter a valid website link, such as https://example.com.");
    }
  }

  function photoType(bytes) {
    const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return "image/png";
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
    if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
    if (["GIF87a", "GIF89a"].includes(text(0, 6))) return "image/gif";
    if (text(4, 8) === "ftyp") {
      const brands = [text(8, 12)];
      for (let offset = 16; offset + 4 <= bytes.length; offset += 4) brands.push(text(offset, offset + 4));
      if (brands.some(brand => brand === "avif" || brand === "avis")) return "image/avif";
      if (brands.some(brand => ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand))) return "image/heic";
    }
    return "";
  }

  async function attachmentPhoto(id, file) {
    if (!file || !Number.isSafeInteger(file.size) || file.size < 12 || typeof file.slice !== "function" ||
        typeof file.name !== "string") throw new TaskError("Choose a photo file.");
    if (file.size > attachmentLimits.photoBytes) throw new TaskError("Each photo must be 8 MB or smaller.");
    const contentType = photoType(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
    if (!contentType) throw new TaskError("Choose a JPG, PNG, WebP, GIF, AVIF, or HEIC photo.");
    const name = file.name.replace(/[\/\\\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Photo";
    return { id, kind: "image", name, contentType, size: file.size };
  }

  function attachmentFields(items) {
    if (!Array.isArray(items) || items.length > attachmentLimits.count) throw new TaskError("Add up to five attachments per task.");
    const ids = new Set();
    return items.map(item => {
      if (!item || !validId(item.id) || ids.has(item.id)) throw new TaskError("Invalid attachment.");
      ids.add(item.id);
      if (item.kind === "link") return attachmentLink(item.id, item.url);
      if (item.kind === "image" && typeof item.name === "string" && item.name.length > 0 && item.name.length <= 120 &&
          photoTypes.includes(item.contentType) && Number.isSafeInteger(item.size) && item.size >= 12 &&
          item.size <= attachmentLimits.photoBytes) {
        return { id: item.id, kind: "image", name: item.name, contentType: item.contentType, size: item.size };
      }
      throw new TaskError("Invalid attachment.");
    });
  }

  function fields(input, previousAttachments = []) {
    if (!input || typeof input.title !== "string" || typeof input.description !== "string") {
      throw new TaskError("Check the title and description.");
    }
    const title = input.title.trim();
    const description = input.description.trim();
    const assignee = input.assignee ?? "";
    if (!title || title.length > 100 || description.length > 2000 ||
        (assignee !== "" && !assignees.includes(assignee)) || !Object.hasOwn(priorities, input.priority) ||
        !Object.hasOwn(statuses, input.status) || !validDate(input.dueDate)) {
      throw new TaskError("Check the title, assignee, priority, and due date.");
    }
    return {
      title, description, assignee, priority: input.priority,
      status: input.status, dueDate: input.dueDate,
      attachments: attachmentFields(input.attachments ?? previousAttachments),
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
    if (operation?.type === "clearDone") {
      const through = typeof operation.through === "string" ? new Date(operation.through) : new Date(NaN);
      if (!Number.isFinite(through.valueOf()) || through.toISOString() !== operation.through) {
        throw new TaskError("Refresh the board before clearing Done.");
      }
      let changed = false;
      const next = tasks.map(task => {
        if (task.status !== "done" || task.archivedAt || !task.completedAt || task.completedAt > operation.through) return task;
        changed = true;
        return { ...task, archivedAt: now, revision: task.revision + 1 };
      });
      return { tasks: changed ? next : tasks, changed };
    }
    if (!operation || !validId(operation.id)) {
      throw new TaskError("Invalid task request.");
    }
    const current = tasks.find(task => task.id === operation.id);
    if (operation.type === "create") {
      if (current) return { tasks, changed: false, task: current };
      if (!creators.includes(operation.fields?.creator)) throw new TaskError("Choose who created the task.");
      let task = {
        ...fields(operation.fields), id: operation.id, creator: operation.fields.creator,
        createdAt: now, completedAt: null, completions: [], revision: 1,
      };
      if (task.status === "done") task = complete(task, now);
      return { tasks: [...tasks, task], changed: true, task };
    }

    if (!current) throw new TaskError("Task not found. Refresh the board.", 404);
    if (operation.type === "claim" && (current.assignee || current.status === "done")) {
      throw new TaskError("This task is no longer available to claim.", 409);
    }
    if (current.revision !== operation.revision) {
      throw new TaskError("Someone updated this task. Refresh the board and try again.", 409);
    }
    let next;
    if (operation.type === "edit") {
      next = { ...current, ...fields(operation.fields, current.attachments) };
    } else if (operation.type === "move" && Object.hasOwn(statuses, operation.status)) {
      if (operation.status === current.status) return { tasks, changed: false, task: current };
      next = { ...current, status: operation.status };
    } else if (operation.type === "claim" && assignees.includes(operation.assignee)) {
      next = { ...current, assignee: operation.assignee };
    } else {
      throw new TaskError("Invalid task action.");
    }
    if (next.status === "done" && current.status !== "done") next = complete(next, now);
    if (next.status !== "done") {
      next.completedAt = null;
      delete next.archivedAt;
    }
    next.revision += 1;
    return { tasks: tasks.map(task => task.id === next.id ? next : task), changed: true, task: next };
  }

  globalThis.SunaModel = Object.freeze({
    creators, assignees, priorities, statuses, mutate, TaskError,
    validId, attachmentLimits, attachmentLink, attachmentPhoto,
  });
})();
