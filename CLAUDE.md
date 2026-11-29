# DVI 精通助手 · 项目说明

Deep Vein Idle（DVI）的油猴单文件插件，游戏数据全部在运行时从游戏 bundle 解析。没有构建步骤，改完直接装。

## 文件

| 文件 | 作用 |
| --- | --- |
| `[DVI]精通助手-重置版.user.js` | 主插件，约 490 KB 单文件。包含核心计算库、游戏数据加载器、注入游戏的 UI 面板 |
| `tools/verify-data.cjs` | 数据校验脚本，抓线上 bundle 并断言关键字段 |
| `tools/rename-sim.cjs` | 压缩名回归测试，改名后重跑解析，抓硬编码压缩符号 |
| `tools/bundle-cache.cjs` | 抓取线上 bundle 并按游戏版本本地留存原版到 `bundles/<版本>/`（不进 git） |
| `CLAUDE.md` | 本文件，开发约定与提交规范 |

## 插件结构（单文件内）

1. `DVIPlannerCore`：第 20~1470 行左右。物品编解码、品质概率、锻造估算、任务排序、材料与收益计算。纯函数，不依赖 DOM。
2. `GAME_DATA_LOADER`：负责从游戏 bundle 提取数据并校验。`adaptGameSource` 里硬编码了大量游戏内部变量名和函数体原文，游戏改结构就会触发「自动适配校验失败」。
3. `bootMasteryAssistant`：UI 面板。数据源优先用 sessionStorage 缓存，其次现场解析 bundle；解析失败时面板报错并给重试按钮，无内置数据兜底。

## 数据同步机制

- 指纹算法是 FNV-1a：`长度:8位十六进制`，与插件内 `sourceFingerprint` 一致，用于判断 bundle 是否变化。
- 适配器面向 1.0.1231：`adaptiveSchema` 内含 R9 变体、`relayout` 结构补丁与 `pin` 常驻绑定；`reshaped` 角色跳过旧文本校验。
- `pin` 指向游戏压缩后的变量名，每次发版都可能移位，只当快路径：绑定时要求定义类型一致，绑定后再由语义定位覆盖。
- 语义自动定位（`adaptGameSource` 里 `bindRounds` 之后、`relocate` 区块）：收藏阈值/点数/品质倍率/宠物首点/全局倍率从收藏点数函数的函数体定位；宠物阈值按 `?mj:ij` 结构定位；排除集合按 `new Set([...])` 含 200、70 定位；工具幸运按 `数组[rarity(e)]+...` 用法定位；战斗宠物概率按含 `kind:"pet"` 的函数里小于 1e-4 的数值定位；每强化加成按 `.statPerPlus:` 定位；烟花火药按物品名定位；技能名按含 `melee:"Melee"` 的对象定位；制造技能组按含 cooking/crafting/enhancing 且不含 mining 的字符串数组定位；可交易特例 id 70 按 `.value>0||id===X` 定位；技能宠物表按 `X=Y.filter(e=>te.alchemy||e.skill!=="alchemy")` 过滤链定位（读取后按 `skills` 过滤掉 alchemy 行）。全部按值校验，命中后抢占符号并重跑绑定轮次。若游戏改的是这些特征本身（键名、排除 id），仍需人工更新规则。
- 宠物判定角色 `dx` 同时接受 1229 的 `const o=go(c);return o>=A&&o<=B` 与 1231 的链式判定（两个区间 + 辅助函数 + `数组.includes(o)`）：提取时把判定函数及其调用的辅助函数体按 `const <局部>=<解码>(<参数>);return <表达式>` 递归编译，输入是基础物品 id，解码函数按恒等处理；编译后要求 `h4` 技能宠物全部判为宠物，否则报错。
- 提取器支持通用表达式求值（成员/下标/三目/typeof/void/Object.freeze/keys/values/entries、filter/map/flatMap、数组 `includes`、数组内 `...X.map(...)` 展开）。
- 函数体校验用 `relaxPattern`：正则里单字母局部变量名改成通配，校验只依赖结构、字符串、数字和角色名，不随压缩改名失效；`parseExpression` 的局部键从函数签名或首个局部声明读取。1229 起删掉了已不适用且角色绑定不上的校验（`ff`、`_D`、`Ce`、`Bt`、`BS`、`aF`、`fF`、`Mq`、`tT`、`recordUpgrade`、`jobQuality`、`jobOutput`、`jobInputs` 及 `BC`/`Nd` 的 exact 对比），不要再把它们改回“找不到就跳过”。
- 不做兜底：解析任何环节缺失或失配都直接报错，面板显示失败原因和重试按钮，不提供缺省值、不吞错误、不回退旧数据。
- 角色名可能与游戏自身的压缩变量同名（如 `cb`、`xz`）：`...X.map(...)` 的接收者按原始符号解析，角色读不到绑定值时不回退原始符号，避免张冠李戴。
- 特性开关（如 `ALCHEMY`）按关闭处理；alchemy 技能与其物品、工具不进入数据。
- 地牢补给类作业（`Dungeon supplies`，磨刀石/箭/符文等）每次制作产出 1 个；游戏表里的 `qty`（10）是地牢消耗量，加载器把这类作业的 `output.qty` 统一置 1，任务次数、预填数量、收藏进度都按 1 算。
- 摊位类作业（Stalls，面包摊等）一次产出多个，属于正常多产出，直接用 `output.qty`。
- 强化（forge）按 1.0.1229 模型：加载器从游戏配置对象（`{maxPlus,fallFrom,...}`）、点数公式（阶/品质/步进权重、除数、最小点数、上限 +15）、费用表（阶位/品质/特例物品）与概率常量语义提取；CORE 的 `forgeEstimate` 实现分段成功率（+20 后掉档、+25 后固定 42%）、技能/精通/家园加成、核心 +3%、保底、保护卷轴失败掉级/归零、分段金币碎片与精华费用，DP 求期望次数与消耗。强化日志键为 `(tier-1)*5+rarity`、位为 `plus-1`；`enhancePity` 参与保底估算。强化任务只到 +15（点数上限），+15 以后不产生任务。
- 插件只用实时数据：bundle 下载后现场解析，成功结果按「url + 指纹」写入 sessionStorage；同标签页刷新直接复用。设置页有「清除数据缓存」按钮（两次点击确认），清掉该缓存并强制重新解析。新增或改动数据结构时同步升 `DATA_FORMAT_VERSION`，旧缓存会自动失效，避免新代码读旧字段报错。
- 插件空闲时每 5 分钟重取首页 HTML，解析出新的入口 bundle 地址；与当前 bundle 不同就自动下载重新解析，无需刷新页面。
- 解析失败没有兜底，面板显示失败原因和重试按钮，需等插件发布新版解析规则。

## 官方耗时对齐

- 采集与制造类时间按官方收藏面板口径计算：普通品阶不除品质命中率；非普通用「约 N 次（看运气）」。
- 插件会在收藏面板隐藏时，用面板自己的模式/技能页点击事件触发官方渲染，读取 `.cg-goal` 里的 `.cg-head` / `.cg-what` / `.cg-time`，得到官方数字；结果按「物品:品阶」缓存 120 秒。
- 官方数字经 `options.officialRates` 传进规划：gather/craft 任务的 `expectedSeconds` 被替换为官方值，参与难度打分、耗时排序与路线总时长；扫描完成后会自动重排一次。
- 面板可见时不扫描，避免干扰；扫描失败或拿不到数据时回退到本地计算。
- 官方数据只在物品解锁后才存在（锁定物品没有耗时）。
- 同一次隐藏面板扫描也会读「可用精通」和「精通已得」：标题旁的 `[data-coll-title]`（游戏显示的点数，已扣花费）与 `.coll-status` 的第一个 `<b>`（已得总点数）。统计只显示这两个游戏值，读不到时显示「—」，不再用插件自算值兜底；角色切换时清空。这组数字只影响统计显示，不参与规划。
- 面板展开时立即读一次这两项，之后每 5 秒轻量刷新（只切换收藏面板的两个模式触发渲染，不扫全表）；面板收起即停止刷新。

## 开发与验证

- 语法检查：`node --check "[DVI]精通助手-重置版.user.js"`。
- 核心逻辑可离线测试：抽出 `(function (root, factory) {` 到 `const CORE = module.exports;` 之间的代码，配合一份从 bundle 提取出的数据 JSON 在 Node 里跑 `normalizeCharacter` / `planTasks`。
- UI 与游戏联动只能实机验证：装进油猴、打开游戏页、看控制台报错。
- 单文件很大，禁止整体格式化或压缩；改动只动相关行，保留原有注释和压缩风格。
- 关键数据字段校验：`node tools/verify-data.cjs`（自动抓线上首页与入口 bundle），或 `node tools/verify-data.cjs 某个bundle.js`。脚本打印收藏阈值/点数/品质倍率/宠物首点/排除集合/工具幸运/战斗宠物概率/每强化加成/烟花火药，并做合理性断言；`--save` 更新 `tools/data-baseline.json`，默认会与基线对比。游戏正常调数值导致的基线差异可直接重存；出现结构性错位（如阈值变成 [9,9]）要按规则排查。
- 压缩名回归测试：`node tools/rename-sim.cjs`（同样支持传本地 bundle，`DVI_PLUGIN` 可指定插件文件）。脚本把 bundle 顶层函数声明连同引用统一改名后重跑解析，成功且关键字段与原名一致才算通过；失败说明加载器里还有硬编码的压缩符号（如旧版 `function xD`），应在规则里改用捕获符号或稳定键名。词法分析复用插件内的 `tokenize`（测试时注入暴露），不另写词法器。
- 原版 bundle 留存：`node tools/verify-data.cjs`、`node tools/rename-sim.cjs` 抓线上 bundle 时，以及直接运行 `node tools/bundle-cache.cjs`，都会按游戏版本把原版保存到 `bundles/<版本>/<入口文件名>`；已存在则跳过。`bundles/` 已加入 `.gitignore`，只作为本地资料，用于发版后对比新旧结构。版本号取 bundle 内 `[{version:"x.y.z"` 记录的最大值，解析失败时也能归档。
- 每次改动插件都要升版本号：`@version` 和 `PLUGIN_VERSION` 两处同步 +1（默认 patch，如 1.2.4 → 1.2.5），保持完全一致；只改文档不用升。

## Git 规范

- 每完成一个任务提交一次，提交信息用 Conventional Commits，**说明文字始终用中文**。
- 类型用 `feat` / `fix` / `docs` / `chore` / `refactor` / `test` / `perf` 等。
- 示例：
  - `feat: 路线优先新增名称排序`
  - `feat: 增加目标数量区间筛选`
  - `fix: 采集耗时对齐官方收藏面板`
  - `docs: 添加 CLAUDE.md 与提交规范`
- 提交信息首行不超过 72 字符，必要时加中文正文说明动机与影响。
- **只提交，不推送**；不添加远程仓库，不执行 `git push`。
