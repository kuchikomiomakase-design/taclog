// /api/kyozai : teaching material (the small screenshots + reads of one analysis) saved automatically for the operator.
//   POST {teamId, check:true}        -> {on}  whether this team's material is saved automatically
//   POST {teamId, name, b64}         -> {ok, path}
// Only for the operator's own teams (teams.no_limit), and only when KYOZAI_GITHUB_TOKEN is set in Cloudflare.
// The zip goes into a PRIVATE GitHub repository (KYOZAI_REPO, default kuchikomiomakase-design/taclog-kyozai);
// the newest KEEP files are kept. Recordings themselves are never sent - only what the export button would put in the zip.
const { send, fail, readBody, getUser, membership, noLimit, env } = require("./_lib");
const KEEP = 10;

async function gh(path, opts = {}) {
  const r = await fetch("https://api.github.com/repos/" + env("KYOZAI_REPO", "kuchikomiomakase-design/taclog-kyozai") + path, {
    ...opts,
    headers: { authorization: "Bearer " + env("KYOZAI_GITHUB_TOKEN"), accept: "application/vnd.github+json", "user-agent": "taclog", "content-type": "application/json" },
  });
  const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch (e) {}
  if (!r.ok) { const e = new Error("github " + r.status + ": " + ((d && d.message) || t).slice(0, 200)); e.status = 502; throw e; }
  return d;
}

module.exports = async (req, res) => {
  try {
    const auth = await getUser(req); if (!auth) return fail(res, 401, "ログインしてください。");
    const url = new URL(req.url, "http://x");
    const body = req.method === "POST" ? await readBody(req) : {};
    const teamId = body.teamId || url.searchParams.get("teamId");
    const m = await membership(teamId, auth); if (!m) return fail(res, 403, "このチームのメンバーではありません。");
    // whether it works, and if not why (shown only to the operator's own teams)
    let on = false, why = "";
    if (!(await noLimit(teamId))) why = "not_owner_team";
    else if (!env("KYOZAI_GITHUB_TOKEN")) why = "no_token";
    else { try { await gh(""); on = true; } catch (e) { why = "github: " + e.message; } }
    if (req.method !== "POST" || body.check) return send(res, 200, { on, why });
    if (!on) return send(res, 200, { ok: false, skipped: true });
    const b64 = String(body.b64 || "");
    if (!b64 || b64.length > 60_000_000) return fail(res, 400, "教材が大きすぎます。");
    const jst = new Date(Date.now() + 9 * 3600e3).toISOString().replace(/[-:]/g, "").replace("T", "_").slice(0, 15);
    const name = String(body.name || "kyozai.zip").replace(/[^\w.\-]+/g, "_").slice(0, 80);
    const path = "kyozai/" + jst + "__" + name;
    await gh("/contents/" + path, { method: "PUT", body: JSON.stringify({ message: "kyozai " + jst, content: b64 }) });
    // keep only the newest KEEP files
    try {
      const list = (await gh("/contents/kyozai")) || [];
      const old = list.filter((f) => f.type === "file").sort((a, b) => (a.name < b.name ? 1 : -1)).slice(KEEP);
      for (const f of old) await gh("/contents/" + f.path, { method: "DELETE", body: JSON.stringify({ message: "drop old kyozai", sha: f.sha }) });
    } catch (e) {}
    send(res, 200, { ok: true, path });
  } catch (e) {
    fail(res, e.status || 500, e.status ? e.message : "教材の保存に失敗しました。");
  }
};
