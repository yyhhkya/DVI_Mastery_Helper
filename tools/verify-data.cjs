#!/usr/bin/env node
'use strict';
// 校验关键数据字段：从游戏 bundle 现场解析，打印 10 个字段并做合理性断言。
// 用法：node tools/verify-data.cjs [bundle.js]
// 不带参数时自动取线上首页的入口 bundle；--save 写入 tools/data-baseline.json，默认有基线时做对比。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const userFile = path.join(root, '[DVI]精通助手-新数据版.user.js');
const baselineFile = path.join(__dirname, 'data-baseline.json');
const home = process.env.DVI_HOME || 'https://deepveinidle.com/';

function loadExtractor() {
  const lines = fs.readFileSync(userFile, 'utf8').split('\n');
  const start = lines.findIndex(line => line === '(function () {');
  const end = lines.findIndex(line => line.startsWith('const GAME_DATA_LOADER = module.exports;'));
  if (start < 0 || end < 0) throw new Error('无法定位插件内的加载器代码');
  const code = '(function(){' + lines.slice(start + 1, end + 1).join('\n') + '\n;return GAME_DATA_LOADER;})()';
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

function summarize(data) {
  const collection = data.rules.collection;
  const timing = data.rules.workTiming;
  const petRow = data.collectionSources.find(row => row.kind === 'combat' && row.sourceType === 'pet');
  const powder = data.items.find(item => item.name === 'Firework powder');
  return {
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

function check(fields, data) {
  const problems = [];
  const int = Array.isArray(fields.thresholds) && fields.thresholds.every(Number.isInteger);
  if (!int || !fields.thresholds.length) problems.push('收藏阈值不是整数数组');
  if (fields.thresholds.some((value, index) => index && value <= fields.thresholds[index - 1])) problems.push('收藏阈值不是严格递增');
  if (fields.incrementPoints.length !== fields.thresholds.length) problems.push('点数与阈值长度不一致');
  if (fields.rarityMultipliers.length !== data.rules.rarityNames.length) problems.push('品质倍率数量与品质数不一致');
  if (!(fields.petFirst > 0)) problems.push('宠物首点非正');
  if (!fields.excludedItemIds.includes(200) || !fields.excludedItemIds.includes(70)) problems.push('排除物品缺少 200/70');
  if (fields.toolLuckByRarity.length !== data.rules.rarityNames.length) problems.push('工具幸运数量与品质数不一致');
  if (!(fields.combatPetChance > 0 && fields.combatPetChance < 1e-4)) problems.push('战斗宠物概率不在 (0, 1e-4)');
  if (!(fields.toolPlusPerLevel > 0 && fields.toolPlusPerLevel < 1)) problems.push('每强化加成比例异常');
  if (!Number.isSafeInteger(fields.fireworkPowderId)) problems.push('未找到烟花火药物品');
  return problems;
}

(async () => {
  try {
    const file = process.argv.find(arg => arg.endsWith('.js'));
    const source = file ? fs.readFileSync(file, 'utf8') : await fetchBundle();
    const data = loadExtractor().extractGameData(source, { sourceUrl: 'local', bundle: 'local', retrievedDate: new Date().toISOString().slice(0, 10) });
    const fields = summarize(data);
    console.log('游戏版本:', data.version, '| 物品', data.items.length, '| 作业', data.jobs.length);
    for (const [key, value] of Object.entries(fields)) console.log(key + ':', JSON.stringify(value));

    if (process.argv.includes('--save')) {
      fs.writeFileSync(baselineFile, JSON.stringify(fields, null, 2) + '\n');
      console.log('\n已写入基线:', path.relative(root, baselineFile));
    } else if (fs.existsSync(baselineFile)) {
      const baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
      const changed = Object.keys(fields).filter(key => JSON.stringify(fields[key]) !== JSON.stringify(baseline[key]));
      console.log(changed.length ? '\n与基线不同: ' + changed.join(', ') : '\n与基线一致');
    }

    const problems = check(fields, data);
    if (problems.length) {
      console.log('\n校验失败:');
      for (const problem of problems) console.log('-', problem);
      process.exitCode = 1;
    } else {
      console.log('\n校验通过');
    }
  } catch (error) {
    console.error('校验中断:', error.message);
    process.exitCode = 1;
  }
})();
