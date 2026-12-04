(() => {
  "use strict";

  const { TaskError } = globalThis.SunaModel;
  const api = "https://sunatask-api.akelmendi029.chatgpt.site";

  async function request(path, { token, body, photo = false } = {}) {
    const headers = { Accept: photo ? "image/*, application/json" : "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const multipart = body instanceof FormData;
    if (body !== undefined && !multipart) headers["Content-Type"] = "application/json";
    let result;
    try {
      result = await fetch(api + path, {
        headers,
        method: body === undefined ? "GET" : "POST",
        body: multipart || body === undefined ? body : JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(multipart || photo ? 90000 : 15000),
      });
    } catch {
      throw new TaskError("Couldn’t connect to the board. Try again.", 502);
    }
    if (photo && result.ok) return result.blob();
    const data = await result.json().catch(() => null);
    if (!result.ok) throw new TaskError(data?.error || "Couldn’t open the board. Try again.", result.status);
    if (!data) throw new TaskError("The board returned an invalid response.", 502);
    return data;
  }

  async function signIn(password) {
    const data = await request("/session", { body: { password } });
    if (typeof data.token !== "string") throw new TaskError("Couldn’t sign in. Try again.", 502);
    return data.token;
  }

  async function read(token) {
    const data = await request("/tasks", { token });
    if (!Array.isArray(data.tasks)) throw new TaskError("The board returned an invalid response.", 502);
    return data;
  }

  async function save(token, operation, photos) {
    let body = operation;
    if (photos?.size) {
      body = new FormData();
      body.set("operation", JSON.stringify(operation));
      for (const [id, file] of photos) body.set("photo-" + id, file);
    }
    const data = await request("/tasks", { token, body });
    if (!Array.isArray(data.tasks)) throw new TaskError("The board returned an invalid response.", 502);
    return data.tasks;
  }

  function photo(token, taskId, photoId) {
    return request(`/tasks/${encodeURIComponent(taskId)}/images/${encodeURIComponent(photoId)}`, { token, photo: true });
  }

  globalThis.SunaStorage = Object.freeze({ read, save, signIn, photo });
})();
