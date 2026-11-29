#!/usr/bin/env node
'use strict';
// 压缩名回归测试：把 bundle 顶层函数声明连同引用统一改名后，要求数据解析仍然成功，
// 且关键字段与原名解析一致。用于发现加载器里硬编码的压缩符号（如旧版的 function xD）。
// 词法与括号配对复用插件内的 tokenize，测试时通过源码注入暴露，避免另写一套易漂移的词法器。
// 用法：node tools/rename-sim.cjs [bundle.js]
// 不带参数时自动取线上首页的入口 bundle；DVI_PLUGIN 可指定被测插件文件。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const userFile = process.env.DVI_PLUGIN || path.join(root, '[DVI]精通助手-重置版.user.js');
const home = process.env.DVI_HOME || 'https://deepveinidle.com/';

function loadExtractor() {
  const lines = fs.readFileSync(userFile, 'utf8').split('\n');
  const start = lines.findIndex(line => line === '(function () {');
  const end = lines.findIndex(line => line.startsWith('const GAME_DATA_LOADER = module.exports;'));
  if (start < 0 || end < 0) throw new Error('无法定位插件内的加载器代码');
  let body = lines.slice(start + 1, end + 1).join('\n');
  if (!body.includes('return adaptGameSource;')) throw new Error('加载器结构变化，无法暴露词法器');
  body = body.replace('return adaptGameSource;', 'Object.assign(globalThis,{__renameInternals:{tokenize}});return adaptGameSource;');
  const code = '(function(){' + body + '\n;return {loader:GAME_DATA_LOADER,tokenize:globalThis.__renameInternals.tokenize};})()';
  return vm.runInNewContext(code, { console, Date, Math, JSON, performance: { now: () => Date.now() } }, { filename: 'extractor.js' });
}

async function fetchBundle() {
  const page = await fetch(home, { headers: { accept: 'text/html' } });
  const html = await page.text();
  const matches = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+\.m?js)"/g)].map(match => new URL(match[1], home).href);
  const entry = matches.find(url => /\/(?:index|main|app|game|client)[-_.][\w-]{6,}\.m?js$/i.test(url)) || matches[0];
  if (!entry) throw new Error('首页未找到入口 bundle');
  console.log('bundle:', entry);
  const response = await fetch(entry);
  if (!response.ok) throw new Error('下载 bundle 失败 HTTP ' + response.status);
  return response.text();
}

function topLevelFunctions(tokens) {
  const names = new Set();
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.value === '{') { depth++; continue; }
    if (token.value === '}') { depth--; continue; }
    if (depth !== 0 || token.value !== 'function' || token.type !== 'name') continue;
    const previous = tokens[i - 1];
    if (previous && ![';', '}', 'export', 'async'].includes(previous.value)) continue;
    let at = i + 1;
    if (tokens[at]?.value === '*') at++;
    if (tokens[at]?.type === 'name' && tokens[at + 1]?.value === '(') names.add(tokens[at].value);
  }
  return [...names];
}

// 属性访问和对象键保持原名，其余同名标识符（声明与引用）一起改。
// 不做方法名特判：数组/参数里的函数调用也长成 `<名>(`，按上下文判定不可靠。
function isPropertyPosition(tokens, index) {
  const previous = tokens[index - 1];
  if (previous && (previous.value === '.' || previous.value === '?.')) return true;
  const next = tokens[index + 1];
  if (next?.value === ':') {
    if (!previous || ['{', ','].includes(previous.value)) return true;
  }
  return false;
}

function renameTopLevelFunctions(source, tokens) {
  const names = topLevelFunctions(tokens);
  const identifiers = new Set(tokens.filter(token => token.type === 'name').map(token => token.value));
  const rename = new Map();
  for (const name of names) {
    let next = 'Zq' + rename.size + 'Rs';
    while (identifiers.has(next)) next += 'x';
    identifiers.add(next);
    rename.set(name, next);
  }
  let out = '', at = 0;
  tokens.forEach((token, index) => {
    if (token.start > at) out += source.slice(at, token.start);
    at = token.end;
    const replacement = token.type === 'name' && rename.has(token.value) && !isPropertyPosition(tokens, index) ? rename.get(token.value) : null;
    out += replacement ?? token.value;
  });
  if (at < source.length) out += source.slice(at);
  return { source: out, names, rename };
}

function summarize(data) {
  const collection = data.rules.collection;
  const timing = data.rules.workTiming;
  const petRow = data.collectionSources.find(row => row.kind === 'combat' && row.sourceType === 'pet');
  const powder = data.items.find(item => item.name === 'Firework powder');
  return {
    version: data.version,
    items: data.items.length,
    jobs: data.jobs.length,
    sources: data.collectionSources.length,
    upgrades: data.upgrades.length,
    thresholds: collection.thresholds,
    incrementPoints: collection.incrementPoints,
    rarityMultipliers: collection.rarityMultipliers,
    petFirst: collection.petFirst,
    excludedItemIds: collection.excludedItemIds,
    toolLuckByRarity: timing.toolLuckByRarity,
    combatPetChance: petRow ? petRow.chance : null,
    toolPlusPerLevel: timing.toolPlusPerLevel,
    fireworkPowderId: powder ? powder.id : null,
  };
}

async function main() {
  try {
    const file = process.argv.find(arg => arg.endsWith('.js'));
    const source = file ? fs.readFileSync(file, 'utf8') : await fetchBundle();
    const extractor = loadExtractor();
    const meta = { sourceUrl: 'local', bundle: 'local', retrievedDate: '2026-11-29' };
    const original = summarize(extractor.loader.extractGameData(source, meta));
    const tokens = extractor.tokenize(source);
    const renamed = renameTopLevelFunctions(source, tokens);
    console.log('顶层函数:', renamed.names.length, '| 词法单元:', tokens.length);
    if (!renamed.names.length) throw new Error('未识别到顶层函数声明，测试样本无效');

    let simulated;
    try {
      simulated = summarize(extractor.loader.extractGameData(renamed.source, meta));
    } catch (error) {
      const sample = renamed.names.slice(0, 5).map(name => `${name}→${renamed.rename.get(name)}`).join(', ');
      throw new Error(`重命名后解析失败（疑似硬编码压缩名；改名样例 ${sample}）：${String(error.message || error)}`);
    }

    const changed = Object.keys(original).filter(key => JSON.stringify(original[key]) !== JSON.stringify(simulated[key]));
    if (changed.length) throw new Error('重命名前后解析结果不一致: ' + changed.join(', '));
    console.log('重命名前后解析一致，通过（游戏版本', original.version + '）');
  } catch (error) {
    console.error('校验中断:', error.message);
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { topLevelFunctions, renameTopLevelFunctions };
