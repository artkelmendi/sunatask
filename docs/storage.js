(() => {
  "use strict";

  const { TaskError, mutate } = globalThis.SunaModel;
  const url = "https://api.github.com/repos/artkelmendi/sunatask-data/contents/tasks.json";
  const maxBoardBytes = 900000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const validKey = key => /^github_pat_[A-Za-z0-9_]{20,244}$/.test(key);

  async function github(key, options = {}) {
    if (!validKey(key)) throw new TaskError("Përdor çelësin GitHub të ekipit.", 401);
    const headers = { Accept: "application/vnd.github+json", Authorization: "Bearer " + key };
    if (options.body) headers["Content-Type"] = "application/json";
    try {
      return await fetch(url, {
        ...options, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new TaskError("Lidhja me GitHub dështoi. Provo sërish.", 502);
    }
  }

  function statusError(result) {
    if (result.status === 401 || result.status === 404) {
      return new TaskError("Çelësi është i pavlefshëm, ka skaduar ose s’ka qasje te tabela.", 401);
    }
    if (result.status === 429 || result.headers.get("X-RateLimit-Remaining") === "0") {
      return new TaskError("GitHub ka kufizuar kërkesat. Provo pas pak.", 429);
    }
    if (result.status === 403) return new TaskError("Çelësit i duhet leja «Contents: Read and write» te sunatask-data.", 403);
    return new TaskError("GitHub s’mund ta hapte ose përditësonte tabelën. Provo sërish.", 502);
  }

  async function read(key) {
    const result = await github(key);
    if (!result.ok) throw statusError(result);
    try {
      const file = await result.json();
      if (file.type !== "file" || file.encoding !== "base64" || typeof file.sha !== "string") throw new Error();
      const bytes = Uint8Array.from(atob(file.content), character => character.charCodeAt(0));
      const tasks = JSON.parse(decoder.decode(bytes));
      if (!Array.isArray(tasks)) throw new Error();
      return { tasks, sha: file.sha };
    } catch {
      throw new TaskError("Skedari i ekipit është i pavlefshëm.", 502);
    }
  }

  function encodeBoard(tasks) {
    const bytes = encoder.encode(JSON.stringify(tasks) + "\n");
    if (bytes.length > maxBoardBytes) throw new TaskError("Skedari i ekipit ka arritur kufirin e madhësisë.", 507);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  }

  async function save(key, operation) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const { tasks, sha } = await read(key);
      const update = mutate(tasks, operation);
      if (!update.changed) return update.tasks;
      const result = await github(key, {
        method: "PUT",
        body: JSON.stringify({ sha, content: encodeBoard(update.tasks), message: "Përditëso tabelën e detyrave" }),
      });
      if (result.ok) return update.tasks;
      if (result.status !== 409 && result.status !== 422) throw statusError(result);
    }
    throw new TaskError("Tabela po ndryshohet. Rifreskoje dhe provo sërish.", 409);
  }

  globalThis.SunaStorage = Object.freeze({ read, save, validKey });
})();
