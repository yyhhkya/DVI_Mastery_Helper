# DVI 精通助手 · 项目说明

Deep Vein Idle（DVI）的油猴单文件插件，外加一套游戏数据同步工具。没有构建步骤，改完直接装。

## 文件

| 文件 | 作用 |
| --- | --- |
| `[DVI]精通助手-新数据版.user.js` | 主插件，约 720 KB 单文件。包含核心计算库、游戏数据加载器、内置游戏数据、注入游戏的 UI 面板 |
| `sync-plugin.cjs` | 数据同步脚本。下载游戏入口 bundle，算指纹，更新插件里的版本号/地址/指纹 |
| `一键更新数据.bat` | 双击入口，检查 Node.js 后调用同步脚本 |
| `同步说明.txt` | 面向使用者的同步操作说明 |
| `CLAUDE.md` | 本文件，开发约定与提交规范 |

## 插件结构（单文件内）

1. `DVIPlannerCore`：第 20~1470 行左右。物品编解码、品质概率、锻造估算、任务排序、材料与收益计算。纯函数，不依赖 DOM。
2. `GAME_DATA_LOADER`：负责从游戏 bundle 提取数据并校验。`adaptGameSource` 里硬编码了大量游戏内部变量名和函数体原文，游戏改结构就会触发「自动适配校验失败」。
3. `BUNDLED_GAME_DATA`：一行约 230 KB 的内置游戏数据；旁边是 `BUNDLED_GAME_FINGERPRINT`。
4. `bootMasteryAssistant`：UI 面板。数据源优先用指纹命中的内置数据，其次 sessionStorage 缓存，最后现场解析 bundle。

## 数据同步机制

- 指纹算法是 FNV-1a：`长度:8位十六进制`，与插件内 `sourceFingerprint` 一致。
- 同步脚本只改元信息（`version` / `bundle` / `retrievedDate` / `sourceUrl`）和指纹，**不改内置数据本身**。
- 插件运行时自动兜底：实时 bundle 指纹未知且 `extractGameData` 失败时，改用 `BUNDLED_GAME_DATA`（覆盖新 url/bundle/日期），面板提示「暂用内置数据」，并立即触发一次脚本更新检查；兜底结果不写 sessionStorage 缓存，插件更新后自动换用新数据。
- 插件空闲时每 5 分钟重取首页 HTML，解析出新的入口 bundle 地址；与当前 bundle 不同就自动下载重新解析，无需刷新页面。
- 如果游戏真的新增物品/任务，只换指纹不够，需要重新提取数据。
- 同步脚本默认模板就是输出文件，原地覆盖且不生成 `.bak`；改动前自行备份。

## 官方耗时对齐

- 采集类时间按官方收藏面板口径计算：普通品阶不除品质命中率；非普通用「约 N 次（看运气）」。
- 插件会在收藏面板隐藏时，用面板自己的模式/技能页点击事件触发官方渲染，读取 `.cg-goal` 里的 `.cg-head` / `.cg-what` / `.cg-time`，得到官方数字；结果按「物品:品阶」缓存 120 秒。
- 面板可见时不扫描，避免干扰；扫描失败或拿不到数据时回退到本地计算。
- 官方数据只在物品解锁后才存在（锁定物品没有耗时）。

## 开发与验证

- 语法检查：`node --check "[DVI]精通助手-新数据版.user.js"`。
- 核心逻辑可离线测试：抽出 `(function (root, factory) {` 到 `const CORE = module.exports;` 之间的代码，配合 `BUNDLED_GAME_DATA` 在 Node 里跑 `normalizeCharacter` / `planTasks`。
- UI 与游戏联动只能实机验证：装进油猴、打开游戏页、看控制台报错。
- 单文件很大，禁止整体格式化或压缩；改动只动相关行，保留原有注释和压缩风格。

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
