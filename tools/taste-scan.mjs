// 从本机 Edge/Chrome 历史库抽"内容消费"信号（B站/YouTube/X/GitHub/知乎/CSDN/公众号），
// 输出到 import/ 下（已 gitignore）。白名单外域名一律不采集。
// 用法：node scripts/taste-scan.mjs [--days 120]
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const daysArg = process.argv.indexOf('--days');
const days = daysArg > -1 ? Number(process.argv[daysArg + 1]) : 120;
const local = process.env.LOCALAPPDATA;
const sources = [
  ['chrome', join(local, 'Google/Chrome/User Data/Default/History')],
  ['edge', join(local, 'Microsoft/Edge/User Data/Default/History')],
];
const outDir = 'F:\\pa\\brain\\import';
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

const KEEP = [
  ['bilibili', /(^|\.)bilibili\.com$/, /\/video\/|\/read\/|\/bangumi\/play\//],
  ['youtube', /(^|\.)youtube\.com$|(^|\.)youtu\.be$/, /watch|youtu\.be\//],
  ['x', /(^|\.)x\.com$|(^|\.)twitter\.com$/, /\/[^/]+\/status\/|\/[A-Za-z0-9_]{2,}$/],
  ['github', /(^|\.)github\.com$/, /./],
  ['zhihu', /(^|\.)zhihu\.com$/, /question|p\//],
  ['csdn', /(^|\.)csdn\.net$/, /article/],
  ['wechat', /(^|\.)mp\.weixin\.qq\.com$/, /./],
];

const cut = Math.round(Date.now() / 1000) - days * 86400 + 11644473600;
const rows = [];
for (const [browser, src] of sources) {
  if (!existsSync(src)) continue;
  const tmp = join(outDir, `_${browser}.db`);
  copyFileSync(src, tmp);
  const db = new DatabaseSync(tmp);
  const got = db
    .prepare(
      `SELECT url, title, visit_count, (last_visit_time/1000000 - 11644473600) AS ts
       FROM urls WHERE (last_visit_time/1000000) > ? ORDER BY last_visit_time DESC LIMIT 8000`
    )
    .all(cut);
  db.close();
  for (const r of got) {
    let u;
    try { u = new URL(r.url); } catch { continue; }
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname + u.search;
    const hit = KEEP.find(([, hre, pre]) => hre.test(host) && pre.test(path));
    if (!hit) continue;
    rows.push({ browser, kind: hit[0], host, url: r.url, title: (r.title || '').trim(), ts: Number(r.ts) * 1000 });
  }
}

const byTitle = new Map();
for (const r of rows) {
  const k = r.kind + '|' + (r.title || r.url);
  if (!byTitle.has(k) || byTitle.get(k).ts < r.ts) byTitle.set(k, r);
}
const uniq = [...byTitle.values()].sort((a, b) => b.ts - a.ts);

const byKind = {};
for (const r of uniq) byKind[r.kind] = (byKind[r.kind] || 0) + 1;

const day = (ts) => new Date(ts).toISOString().slice(0, 10);
const digest = uniq
  .filter((r) => r.title && r.title.length > 1)
  .slice(0, 400)
  .map((r) => `${day(r.ts)} | ${r.kind} | ${r.title.replace(/\s+/g, ' ').slice(0, 90)}`)
  .join('\n');

const stamp = new Date().toISOString().slice(0, 10);
const txtFile = join(outDir, `digest-${stamp}.txt`);
const jsonFile = join(outDir, `scan-${stamp}.json`);
writeFileSync(txtFile, `# 内容消费摘要 ${stamp}（近 ${days} 天，已去重）\n# 条数：${JSON.stringify(byKind)}\n\n${digest}\n`, 'utf8');
writeFileSync(jsonFile, JSON.stringify({ scanned_at: new Date().toISOString(), days, byKind, items: uniq }, null, 2), 'utf8');
console.log(JSON.stringify({ txtFile, jsonFile, byKind, total: uniq.length }, null, 2));
