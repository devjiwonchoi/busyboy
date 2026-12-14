import * as NodeHttp from "node:http";

/** Enough of tududi's `/api/v1` for the task view and the director's project link. */
export function startTududi(port) {
  const projects = [];
  const tasks = [];
  let projectSeq = 0;
  let taskSeq = 0;

  const server = NodeHttp.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body = {};
      if (raw.length > 0) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = {};
        }
      }
      const send = (status, payload) => {
        const encoded = payload === undefined ? "" : JSON.stringify(payload);
        response.writeHead(status, { "content-type": "application/json" });
        response.end(encoded);
      };
      if (request.method === "GET" && url.pathname === "/api/health") {
        send(200, { status: "ok" });
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/v1/profile") {
        send(200, { email: "e2e@busyboy.test", name: "e2e" });
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/v1/projects") {
        send(200, { projects });
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/v1/project") {
        projectSeq += 1;
        const project = { uid: `proj-${projectSeq}`, name: String(body.name ?? "project") };
        projects.push(project);
        send(200, project);
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/v1/tasks") {
        const projectUid = url.searchParams.get("project_uid");
        const tagFilter = (url.searchParams.get("tags") ?? "")
          .split(",")
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0);
        const selected = tasks.filter((task) => {
          if (projectUid && task.project_uid !== projectUid) return false;
          if (tagFilter.length === 0) return true;
          const names = task.tags.map((tag) => tag.name);
          return tagFilter.every((tag) => names.includes(tag));
        });
        send(200, { tasks: selected, pagination: { total: selected.length, hasMore: false } });
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/v1/task") {
        taskSeq += 1;
        const task = {
          uid: `task-${taskSeq}`,
          name: String(body.name ?? ""),
          status: 0,
          note: body.note ?? null,
          project_uid: body.project_uid ?? null,
          due_date: body.due_date ?? null,
          due_time: body.due_time ?? null,
          tags: Array.isArray(body.tags) ? body.tags.map((name) => ({ name: String(name) })) : [],
          priority: body.priority ?? null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        tasks.push(task);
        send(200, task);
        return;
      }
      const taskMatch = /^\/api\/v1\/task\/([^/]+)$/u.exec(url.pathname);
      if (taskMatch) {
        const task = tasks.find((item) => item.uid === decodeURIComponent(taskMatch[1]));
        if (!task) {
          send(404, { error: "missing" });
          return;
        }
        if (request.method === "GET") {
          send(200, task);
          return;
        }
        if (request.method === "PATCH") {
          if (typeof body.name === "string") task.name = body.name;
          if ("due_date" in body) task.due_date = body.due_date;
          if ("due_time" in body) task.due_time = body.due_time;
          if ("note" in body) task.note = body.note;
          if ("project_uid" in body) task.project_uid = body.project_uid;
          if ("priority" in body) task.priority = body.priority;
          if ("status" in body) task.status = Number(body.status);
          if (Array.isArray(body.tags)) {
            task.tags = body.tags.map((name) => ({ name: String(name) }));
          }
          task.updated_at = new Date().toISOString();
          send(204);
          return;
        }
      }
      if (/^\/api\/v1\/task\/[^/]+\/comments$/u.test(url.pathname)) {
        send(
          request.method === "GET" ? 200 : 204,
          request.method === "GET" ? { comments: [] } : undefined,
        );
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/v1/tags") {
        send(200, []);
        return;
      }
      send(404, { error: url.pathname });
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      resolve({
        port: bound,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}
