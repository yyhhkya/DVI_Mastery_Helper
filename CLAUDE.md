# DVI 精通助手 · 项目说明

Deep Vein Idle（DVI）的油猴单文件插件，游戏数据全部在运行时从游戏 bundle 解析。没有构建步骤，改完直接装。

## 文件

| 文件 | 作用 |
| --- | --- |
| `[DVI]精通助手-新数据版.user.js` | 主插件，约 490 KB 单文件。包含核心计算库、游戏数据加载器、注入游戏的 UI 面板 |
| `sync-plugin.cjs` | 已废弃：原用于同步内置数据指纹，插件不再内置数据后失效 |
| `一键更新数据.bat` | 已废弃：调用上面的同步脚本 |
| `同步说明.txt` | 已废弃：原同步流程说明 |
| `CLAUDE.md` | 本文件，开发约定与提交规范 |

## 插件结构（单文件内）

1. `DVIPlannerCore`：第 20~1470 行左右。物品编解码、品质概率、锻造估算、任务排序、材料与收益计算。纯函数，不依赖 DOM。
2. `GAME_DATA_LOADER`：负责从游戏 bundle 提取数据并校验。`adaptGameSource` 里硬编码了大量游戏内部变量名和函数体原文，游戏改结构就会触发「自动适配校验失败」。
3. `bootMasteryAssistant`：UI 面板。数据源优先用 sessionStorage 缓存，其次现场解析 bundle；解析失败时面板报错并给重试按钮，无内置数据兜底。

## 数据同步机制

- 指纹算法是 FNV-1a：`长度:8位十六进制`，与插件内 `sourceFingerprint` 一致，用于判断 bundle 是否变化。
- 适配器面向 1.0.1228：`adaptiveSchema` 内含该版本的 R9 变体、`relayout` 结构补丁与 `pin` 常驻绑定；`reshaped` 角色跳过旧文本校验。
- 提取器支持通用表达式求值（成员/下标/三目/typeof/void/Object.freeze、filter/map/flatMap、数组内 `...X.map(...)` 展开）与未绑定角色回退。
- 特性开关（如 `ALCHEMY`）按关闭处理；alchemy 技能与其物品、工具不进入数据。
- 炼制（forge）模型 1228 引入 essence 与新公式，加载器暂以占位规则降级，等核心重做后替换。
- 插件只用实时数据：bundle 下载后现场解析，成功结果按「url + 指纹」写入 sessionStorage；同标签页刷新直接复用。
- 插件空闲时每 5 分钟重取首页 HTML，解析出新的入口 bundle 地址；与当前 bundle 不同就自动下载重新解析，无需刷新页面。
- 解析失败没有兜底，面板显示失败原因和重试按钮，需等插件发布新版解析规则。

## 官方耗时对齐

- 采集与制造类时间按官方收藏面板口径计算：普通品阶不除品质命中率；非普通用「约 N 次（看运气）」。
- 插件会在收藏面板隐藏时，用面板自己的模式/技能页点击事件触发官方渲染，读取 `.cg-goal` 里的 `.cg-head` / `.cg-what` / `.cg-time`，得到官方数字；结果按「物品:品阶」缓存 120 秒。
- 官方数字经 `options.officialRates` 传进规划：gather/craft 任务的 `expectedSeconds` 被替换为官方值，参与难度打分、耗时排序与路线总时长；扫描完成后会自动重排一次。
- 面板可见时不扫描，避免干扰；扫描失败或拿不到数据时回退到本地计算。
- 官方数据只在物品解锁后才存在（锁定物品没有耗时）。

## 开发与验证

- 语法检查：`node --check "[DVI]精通助手-新数据版.user.js"`。
- 核心逻辑可离线测试：抽出 `(function (root, factory) {` 到 `const CORE = module.exports;` 之间的代码，配合一份从 bundle 提取出的数据 JSON 在 Node 里跑 `normalizeCharacter` / `planTasks`。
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
