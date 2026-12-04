import "../docs/model.js";

const { mutate, TaskError } = globalThis.SunaModel;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const day = 86400;
const maxRequestBytes = 12000;
const maxBoardBytes = 900000;

function response(status, data, cors) {
  const headers = {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...cors,
  };
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}

async function jsonBody(request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json") || !request.body) {
    throw new TaskError("Formati i kërkesës është i pavlefshëm.", 415);
  }
  let size = 0;
  let text = "";
  const streamDecoder = new TextDecoder();
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > maxRequestBytes) throw new TaskError("Kërkesa është shumë e madhe.", 413);
    text += streamDecoder.decode(chunk, { stream: true });
  }
  try {
    return JSON.parse(text + streamDecoder.decode());
  } catch {
    throw new TaskError("Kërkesa është e pavlefshme.");
  }
}

function encodeBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function decodeBase64(text) {
  return Uint8Array.from(atob(text), character => character.charCodeAt(0));
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function sessionKey(env) {
  return crypto.subtle.importKey("raw", encoder.encode(JSON.stringify([env.GITHUB_TOKEN, env.TEAM_PASSWORD])),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function createSession(request, env) {
  const input = await jsonBody(request);
  if (!env.TEAM_PASSWORD || typeof input?.password !== "string" || input.password.length > 128 ||
      !equalBytes(await digest(input.password), await digest(env.TEAM_PASSWORD))) {
    throw new TaskError("Fjalëkalimi është i pasaktë.", 401);
  }
  const expiry = String(Math.floor(Date.now() / 1000) + 90 * day);
  const signature = await crypto.subtle.sign("HMAC", await sessionKey(env), encoder.encode(expiry));
  return { token: expiry + "." + encodeBase64(new Uint8Array(signature)) };
}

async function checkSession(request, env) {
  if (!env.TEAM_PASSWORD) return;
  const authorization = request.headers.get("Authorization") || "";
  const match = /^Bearer (\d{10})\.([A-Za-z0-9+/]{43}=)$/.exec(authorization);
  if (match && Number(match[1]) > Math.floor(Date.now() / 1000) &&
      await crypto.subtle.verify("HMAC", await sessionKey(env), decodeBase64(match[2]), encoder.encode(match[1]))) return;
  throw new TaskError("Shkruaj fjalëkalimin e ekipit.", 401);
}

function githubFile(env, options = {}) {
  return fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/contents/tasks.json`, {
    ...options,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + env.GITHUB_TOKEN,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "SunaTask",
      "Content-Type": "application/json",
    },
  });
}

async function readBoard(env) {
  const result = await githubFile(env);
  if (!result.ok) throw new TaskError("Skedari i ekipit s’mund të lexohej. Provo sërish.", 502);
  const file = await result.json();
  if (file.type !== "file" || file.encoding !== "base64" || typeof file.sha !== "string") {
    throw new TaskError("Skedari i ekipit është i pavlefshëm.", 502);
  }
  const tasks = JSON.parse(decoder.decode(decodeBase64(file.content)));
  if (!Array.isArray(tasks)) throw new TaskError("Skedari i ekipit është i pavlefshëm.", 502);
  return { tasks, sha: file.sha };
}

async function saveBoard(env, operation) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { tasks, sha } = await readBoard(env);
    const update = mutate(tasks, operation);
    if (!update.changed) return update.tasks;
    const bytes = encoder.encode(JSON.stringify(update.tasks, null, 2) + "\n");
    if (bytes.length > maxBoardBytes) throw new TaskError("Skedari i ekipit ka arritur kufirin e madhësisë.", 507);
    const saved = await githubFile(env, {
      method: "PUT",
      body: JSON.stringify({ sha, content: encodeBase64(bytes), message: "Përditëso tabelën e detyrave" }),
    });
    if (saved.ok) return update.tasks;
    await saved.text();
    if (saved.status !== 409 && saved.status !== 422) {
      throw new TaskError("Detyra s’mund të ruhej. Provo sërish.", 502);
    }
  }
  throw new TaskError("Tabela po ndryshohet. Rifreskoje dhe provo sërish.", 409);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = {
      "Access-Control-Allow-Origin": env.SITE_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "600",
      "Vary": "Origin",
    };
    if (origin && origin !== env.SITE_ORIGIN) return response(403, { error: "Burimi nuk lejohet." });
    if (request.method === "OPTIONS") return response(204, null, cors);
    try {
      if (!env.SITE_ORIGIN || !/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO || "") || !env.GITHUB_TOKEN) {
        throw new TaskError("Ruajtja e përbashkët ende s’është konfiguruar.", 503);
      }
      const path = new URL(request.url).pathname;
      if (path === "/session" && request.method === "POST") {
        return response(200, await createSession(request, env), cors);
      }
      if (path !== "/tasks") return response(404, { error: "Kjo adresë nuk ekziston." }, cors);
      await checkSession(request, env);
      if (request.method === "GET") {
        return response(200, { tasks: (await readBoard(env)).tasks }, cors);
      }
      if (request.method === "POST") {
        return response(200, { tasks: await saveBoard(env, await jsonBody(request)) }, cors);
      }
      return response(405, { error: "Ky veprim nuk lejohet." }, cors);
    } catch (error) {
      if (error instanceof TaskError) return response(error.status, { error: error.message }, cors);
      return response(502, { error: "Tabela s’mund të lidhej me ruajtjen. Provo sërish." }, cors);
    }
  },
};
