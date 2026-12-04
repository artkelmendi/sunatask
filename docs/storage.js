(() => {
  "use strict";

  const { TaskError } = globalThis.SunaModel;
  const api = "https://sunatask-api.akelmendi029.chatgpt.site";

  async function request(path, { token, body } = {}) {
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let result;
    try {
      result = await fetch(api + path, {
        headers,
        method: body === undefined ? "GET" : "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new TaskError("Couldn’t connect to the board. Try again.", 502);
    }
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

  async function save(token, operation) {
    const data = await request("/tasks", { token, body: operation });
    if (!Array.isArray(data.tasks)) throw new TaskError("The board returned an invalid response.", 502);
    return data.tasks;
  }

  globalThis.SunaStorage = Object.freeze({ read, save, signIn });
})();
