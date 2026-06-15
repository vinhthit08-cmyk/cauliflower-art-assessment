const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function env(name: string, fallback = "") {
  return Netlify.env.get(name) || fallback;
}

function githubConfig() {
  return {
    token: env("GITHUB_TOKEN"),
    repo: env("GITHUB_REPO", "vinhthit08-cmyk/cauliflower-art-assessment"),
    path: env("GITHUB_DATA_PATH", "data/art-class.json"),
    branch: env("GITHUB_BRANCH", "main")
  };
}

function githubUrl(withRef = true) {
  const { repo, path, branch } = githubConfig();
  const base = `https://api.github.com/repos/${repo}/contents/${path}`;
  return withRef ? `${base}?ref=${encodeURIComponent(branch)}` : base;
}

async function githubFetch(url: string, init: RequestInit = {}) {
  const { token } = githubConfig();
  return fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {})
    }
  });
}

async function getFileSha() {
  const res = await githubFetch(githubUrl(true));
  if (res.status === 404) return "";
  if (!res.ok) throw new Error(await res.text());
  const file = await res.json();
  return file.sha || "";
}

async function handleGet() {
  const res = await githubFetch(githubUrl(true));
  if (res.status === 404) {
    return new Response(JSON.stringify({ error: "Data file not found" }), { status: 404, headers: jsonHeaders });
  }
  if (!res.ok) {
    return new Response(await res.text(), { status: res.status, headers: jsonHeaders });
  }
  const file = await res.json();
  const data = Buffer.from(String(file.content || "").replace(/\s/g, ""), "base64").toString("utf8");
  return new Response(data, { headers: jsonHeaders });
}

async function handlePut(req: Request) {
  const data = await req.json();
  const sha = await getFileSha();
  const body: Record<string, string> = {
    message: `保存花菜美术评价数据 ${new Date().toLocaleString("zh-CN")}`,
    content: Buffer.from(JSON.stringify(data, null, 2), "utf8").toString("base64"),
    branch: githubConfig().branch
  };
  if (sha) body.sha = sha;
  const res = await githubFetch(githubUrl(false), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    return new Response(await res.text(), { status: res.status, headers: jsonHeaders });
  }
  return new Response(JSON.stringify({ ok: true }), { headers: jsonHeaders });
}

export default async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: jsonHeaders });
  }
  if (!githubConfig().token) {
    return new Response(JSON.stringify({ error: "Missing GITHUB_TOKEN" }), { status: 500, headers: jsonHeaders });
  }
  if (req.method === "HEAD") {
    return new Response(null, { status: 204, headers: jsonHeaders });
  }
  if (req.method === "GET") return handleGet();
  if (req.method === "PUT") return handlePut(req);
  return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: jsonHeaders });
};

export const config = {
  path: "/api/cloud-data",
  method: ["GET", "PUT", "HEAD", "OPTIONS"]
};
