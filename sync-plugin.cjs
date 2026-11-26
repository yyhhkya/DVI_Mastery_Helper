#!/usr/bin/env node
/*
 * [DVI]精通助手 · 新数据版同步脚本
 *
 * 用途：游戏更新后，自动获取最新游戏 bundle，算出新指纹与版本号，
 *      并写进插件的 BUNDLED_GAME_DATA / BUNDLED_GAME_FINGERPRINT，
 *      让插件重新认出「内置的这份数据」，不再走会失败的自动解析。
 *
 * 用法：
 *   node sync-plugin.cjs                 自动探测游戏首页的入口脚本
 *   node sync-plugin.cjs <js-url>        指定 bundle 地址
 *   node sync-plugin.cjs <本地文件.js>   用本地已下载的 bundle
 *
 * 可选环境变量 / 参数：
 *   第 2 个参数可指定模板插件路径（默认取同目录的
 *   「[DVI]精通助手-新数据版.user.js」或 「[DVI]精通助手-1.2.2.user.js」）
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const GAME_HOME = 'https://deepveinidle.com/';

function log(...a) { console.log(...a); }

function fnvFingerprint(source) {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  return `${source.length}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

async function fetchText(url) {
  const res = await fetch(url, { redirect: 'follow', cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.text();
}

async function findBundleUrl() {
  log('→ 读取游戏首页:', GAME_HOME);
  const html = await fetchText(GAME_HOME);
  const cands = [...html.matchAll(/<script[^>]+src=["']([^"']+\.m?js)["']/gi)].map(m => m[1]);
  const mods = [...html.matchAll(/<link[^>]+href=["']([^"']*index-[\w-]+\.m?js)["']/gi)].map(m => m[1]);
  const all = [...cands, ...mods];
  if (!all.length) throw new Error('首页里没找到 js 脚本地址，请手动把 bundle 地址作为参数传入');
  const scored = all.map(raw => {
    const u = new URL(raw, GAME_HOME);
    const name = u.pathname.split('/').pop();
    let score = 0;
    if (/(^|[-_.])(index|main|app|game|client)([-_.]|$)/.test(name)) score += 30;
    if (/[-_.][\w-]{6,}\.m?js$/.test(name)) score += 20;
    return { url: u.href, name, score };
  }).sort((a, b) => b.score - a.score);
  for (const s of scored) log('   候选:', s.url, '(score', s.score + ')');
  return scored[0].url;
}

function pickVersion(source) {
  const versions = [...source.matchAll(/version:"(1\.0\.\d+)"/g)].map(m => m[1]);
  if (!versions.length) return null;
  versions.sort((a, b) => {
    const na = Number(a.split('.')[2]), nb = Number(b.split('.')[2]);
    return nb - na;
  });
  return versions[0];
}

function findTemplate(dir, explicit) {
  if (explicit) return explicit;
  const names = ['[DVI]精通助手-新数据版.user.js', '[DVI]精通助手-1.2.2.user.js', '[DVI]精通助手.patched.user.js'];
  for (const n of names) {
    const p = path.join(dir, n);
    if (fs.existsSync(p)) return p;
  }
  throw new Error('没找到模板插件，请把插件路径作为第 2 个参数传入');
}

(async function main() {
  const bundleArg = process.argv[2];
  const tplArg = process.argv[3];
  const baseDir = process.env.DVI_DIR || __dirname;
  const tpl = findTemplate(baseDir, tplArg);
  if (!fs.existsSync(tpl)) throw new Error('模板插件不存在: ' + tpl);

  let bundleUrl, source, localFile = null;
  if (bundleArg && /^https?:\/\//i.test(bundleArg)) {
    bundleUrl = bundleArg;
    log('→ 下载指定 bundle:', bundleUrl);
    source = await fetchText(bundleUrl);
  } else if (bundleArg && /\.m?js$/i.test(bundleArg) && fs.existsSync(bundleArg)) {
    localFile = path.resolve(bundleArg);
    bundleUrl = `https://deepveinidle.com/assets/${path.basename(localFile)}`;
    log('→ 读取本地 bundle:', localFile);
    source = fs.readFileSync(localFile, 'utf8');
  } else {
    bundleUrl = await findBundleUrl();
    log('→ 下载 bundle:', bundleUrl);
    source = await fetchText(bundleUrl);
  }

  const fingerprint = fnvFingerprint(source);
  const bundleName = bundleUrl.split('/').pop();
  const version = pickVersion(source) || 'unknown';
  const date = new Date().toISOString().slice(0, 10);
  log('');
  log('   bundle :', bundleName);
  log('   url    :', bundleUrl);
  log('   version:', version);
  log('   length :', source.length, '字符');
  log('   指纹   :', fingerprint);
  log('');

  log('→ 模板插件:', tpl);
  let out = fs.readFileSync(tpl, 'utf8');

  const metaRe = /"version":"[^"]*","bundle":"[^"]*","retrievedDate":"[^"]*","sourceUrl":"[^"]*"/;
  const fpRe = /const BUNDLED_GAME_FINGERPRINT = "[^"]*";/;
  if (!metaRe.test(out)) throw new Error('模板里找不到数据头（version/bundle/retrievedDate/sourceUrl）');
  if (!fpRe.test(out)) throw new Error('模板里找不到 BUNDLED_GAME_FINGERPRINT');

  const beforeFp = out.match(fpRe)[0];
  out = out.replace(metaRe, `"version":"${version}","bundle":"${bundleName}","retrievedDate":"${date}","sourceUrl":"${bundleUrl}"`);
  out = out.replace(fpRe, `const BUNDLED_GAME_FINGERPRINT = "${fingerprint}";`);

  const targets = [
    ["t.cost === 0 ? '0 金/点'", '0 金/点 显示'],
    ['task.cost === 0 ? 0 : task.routeMaterialValue', '0 成本排序'],
  ];
  for (const [needle, label] of targets) {
    if (!out.includes(needle)) log(`   ⚠ 模板里没有「${label}」改动，这一版不会包含它`);
  }

  const outPath = path.join(path.dirname(tpl), '[DVI]精通助手-新数据版.user.js');
  const tmp = path.join(require('os').tmpdir(), 'dvi-sync-check.js');
  fs.writeFileSync(tmp, out, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'inherit' });
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) {}
  }

  if (fs.existsSync(outPath) && path.resolve(outPath) !== path.resolve(tpl)) {
    fs.copyFileSync(outPath, outPath + '.bak');
    log('→ 旧文件已备份为:', '*.bak');
  }
  fs.writeFileSync(outPath, out, 'utf8');
  log('');
  log('✔ 完成:', outPath);
  log('   const BUNDLED_GAME_FINGERPRINT = "' + fingerprint + '";');
  log('');
  log('提示：如果面板里物品/任务明显缺了新内容，说明数据表本身变了，');
  log('      这时只换指纹不够，把新 bundle 交给莫宁重新提取数据。');
})().catch(e => {
  console.error('');
  console.error('✘ 失败:', e && e.message);
  process.exitCode = 1;
});
