#!/usr/bin/env node
'use strict';
// 抓取线上入口 bundle，并按游戏版本在本地留存一份原版，便于发版后对比新旧结构。
// 保存位置：bundles/<游戏版本>/<入口文件名>；bundles/ 默认不进 git，只作为本地资料。
// 用法：node tools/bundle-cache.cjs
// 环境变量：DVI_HOME 覆盖游戏首页地址。
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const bundlesDir = path.join(root, 'bundles');

async function download(home) {
  const page = await fetch(home, { headers: { accept: 'text/html' } });
  const html = await page.text();
  const matches = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+\.m?js)"/g)].map(match => new URL(match[1], home).href);
  const entry = matches.find(url => /\/(?:index|main|app|game|client)[-_.][\w-]{6,}\.m?js$/i.test(url)) || matches[0];
  if (!entry) throw new Error('首页未找到入口 bundle');
  const response = await fetch(entry);
  if (!response.ok) throw new Error('下载 bundle 失败 HTTP ' + response.status);
  return { entry, source: await response.text() };
}

// 版本号取 bundle 内所有 `[{version:"x.y.z"` 记录中的最大值；
// 发布记录与更新日志都是这个结构，最大值即当前版本，解析失败时也能用来归档。
function detectVersion(source) {
  let best = null;
  for (const match of source.matchAll(/\[\{version:"(1\.\d+(?:\.\d+)*)"/g)) {
    if (!best || compareVersions(match[1], best) > 0) best = match[1];
  }
  return best;
}

function compareVersions(a, b) {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function archive(entry, source, version) {
  const folder = path.join(bundlesDir, version || 'unversioned');
  const file = path.join(folder, new URL(entry).pathname.split('/').pop());
  if (fs.existsSync(file)) return { file, created: false };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, source);
  return { file, created: true };
}

async function fetchBundle(home = process.env.DVI_HOME || 'https://deepveinidle.com/') {
  const { entry, source } = await download(home);
  const version = detectVersion(source);
  const saved = archive(entry, source, version);
  console.log('bundle:', entry);
  console.log('版本', version || '(未识别)', saved.created ? '已留存:' : '已存在:', path.relative(root, saved.file));
  return { entry, source, version, file: saved.file };
}

module.exports = { fetchBundle, detectVersion, archive };

if (require.main === module) {
  fetchBundle().catch(error => {
    console.error('抓取失败:', error.message);
    process.exitCode = 1;
  });
}
