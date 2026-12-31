// Explicit IPv4 loopback sockets, not global fetch/HTTP agents or inherited proxy settings.
import * as NodeHttp from "node:http";
import * as NodeNet from "node:net";
import { Guard } from "./local-worker-pilot/stream-json-guard-ts-v1/streamGuard.ts";

const MAX_JSON = 256 * 1024 - 16;
const getRoutes = new Set(["/health", "/props", "/slots", "/v1/models"]);
const postRoutes = new Set(["/apply-template", "/tokenize", "/completion"]);

export function requestLocal(port, route, key, body, timeoutMs) {
  if (
    !Number.isSafeInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !(body === undefined ? getRoutes.has(route) : postRoutes.has(route)) ||
    typeof key !== "string" ||
    !/^[A-Za-z0-9._~+/=-]{16,256}$/.test(key) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120000
  ) {
    throw new Error("Invalid local HTTP request scope");
  }
  if (body !== undefined && (body === null || typeof body !== "object" || Array.isArray(body)))
    throw new Error("Local POST body must be an object");
  const payload = body === undefined ? undefined : JSON.stringify(body);
  if (body !== undefined && typeof payload !== "string") throw new Error("Invalid local POST body");
  if (payload !== undefined && Buffer.byteLength(payload) > 256 * 1024)
    throw new Error("Oversized local HTTP request");
  // Only localhost, direct TCP, no redirects or global agents. Request signal
  // covers the complete response body, not just the header wait.
  const signal = AbortSignal.timeout(timeoutMs);
  return new Promise((resolve, reject) => {
    const req = NodeHttp.request(
      {
        hostname: "127.0.0.1",
        port,
        path: route,
        method: payload === undefined ? "GET" : "POST",
        createConnection: () => NodeNet.connect({ host: "127.0.0.1", port, family: 4 }),
        signal,
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          ...(payload === undefined ? {} : { "Content-Length": Buffer.byteLength(payload) }),
        },
      },
      (res) => {
        // Treat malformed redirects/non-2xx as refusals, never read or follow Location.
        if (
          !Number.isSafeInteger(res.statusCode) ||
          res.statusCode < 200 ||
          res.statusCode >= 300
        ) {
          res.destroy();
          reject(new Error("Local HTTP request refused"));
          return;
        }
        resolve({
          ok: true,
          body: res,
          headers: new Headers({ "content-type": res.headers["content-type"] ?? "" }),
        });
      },
    );
    req.once("error", reject);
    req.end(payload);
  });
}

export async function readLocalJson(port, route, key, body, timeoutMs = 5000) {
  const response = await requestLocal(port, route, key, body, timeoutMs);
  if (
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  ) {
    response.body.destroy();
    throw new Error("Unexpected local metadata content type");
  }
  const parts = [];
  let size = 0;
  // The shared guard requires an object root; metadata /slots has an array
  // root. A fixed wrapper validates either without interpreting response data.
  const guard = new Guard({ maxBytes: MAX_JSON + 16 });
  guard.feed(Buffer.from('{"metadata":'));
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_JSON || guard.feed(chunk).status === "REJECT")
      throw new Error("Invalid or oversized local metadata JSON");
    parts.push(chunk);
  }
  if (guard.feed(Buffer.from("}")).status === "REJECT" || guard.finish().status !== "VALID_SYNTAX")
    throw new Error("Incomplete local metadata JSON");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)));
}
