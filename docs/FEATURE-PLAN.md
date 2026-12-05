# Oriel 功能路线图（对照 macOS Finder）

- 基线版本：`0.1.12`（开发中，未发布）
- 更新日期：2026-12-03
- 图例：`- [x]` 已完成并验证；`- [ ]` 未开始；括号内为粗估规模（S ≤ 1 天，M 2–4 天，L 1–2 周）

## 0. 原则

1. **在 Windows 上还原 Finder 的心智模型**，不做像素级复刻；macOS 生态独有的能力（Tags 跨应用语义、别名、包、AirDrop、iCloud、Spotlight 插件）只在有明确收益时做私有实现。
2. 每一项都要有可执行的验收标准，默认包含：`npm run typecheck`、`npm run build`、一条 Playwright 脚本、手工清单。
3. 不破坏现有能力：虚拟归档路径（`isArchivePath`）、shell 动词治理、大目录性能目标（10 万条首屏 < 300 ms）。
4. Windows 专属逻辑必须用 `platform` 判断兜底；UI 文案保持中文，代码注释保持英文。

---

## 1. 当前基线（0.1.12）

### 浏览与选择
- [x] 图标视图 / 列表视图，虚拟滚动
- [x] 自然排序（`Intl.Collator`，`numeric: true`）
- [x] 文件夹置顶（当前硬编码，见 P2 排序选项）
- [x] 按文件夹记忆视图、排序、分组、滚动位置（`folderViews`）
- [x] 多选：Ctrl / Shift、全选、方向键移动选择
- [x] 底部浮动选择栏（打开 / 重命名 / 复制 / 剪切 / 压缩 / 废纸篓 / 更多）
- [x] 标签页：Ctrl+T / Ctrl+W / Ctrl+Tab、中键关闭、每个标签独立的路径 / 历史 / 视图 / 选择
- [x] 内联重命名：F2 或右键「重命名」，Enter 提交、Esc 取消，自动选中文件名主干
- [x] 输入即选（type-ahead）：连续输入按前缀定位，重复同一字母循环下一个
- [x] 项目复选框：设置中开启后每个项目左上角可勾选，Shift 连选
- [x] 右键菜单可配置，shell 动词默认不合并、合并时最多内联 5 项

### 导航
- [x] 侧边栏（收藏、驱动器、工具、废纸篓）
- [x] 面包屑 + `Ctrl+L` 路径编辑
- [x] 后退 / 前进 / 上一级、历史栈
- [x] 流式名称搜索（当前文件夹 / 本盘 / 所有位置）
- [x] 双窗格（Split）模式

### 文件操作
- [x] 复制 / 剪切 / 粘贴，走系统剪贴板（`CF_HDROP`，可粘到资源管理器/QQ）
- [x] 内部拖放、拖拽悬停 600 ms 进入文件夹、拖到侧边栏
- [x] 重命名、批量重命名、新建文件夹、新建常见文件类型
- [x] ZIP 压缩 / 解压
- [x] 移到废纸篓 / 永久删除，废纸篓页恢复 / 清空
- [x] 删除后可撤销：`Ctrl+Z` 从废纸篓按原路径还原并重新选中
- [x] 冲突处理、操作中心（进度/取消）
- [x] 重命名 / 批量重命名 / 传输 / 删除可撤销

### 预览与元数据
- [x] 预览面板：图片、视频、音频、PDF、SVG、Markdown、Office 抽文本、多选拼贴
- [x] Word（.docx/.docm/.dotx/.dotm）按页原样渲染（docx-preview，懒加载），保留页面尺寸、字体、段间距、图片与表格；自动缩放适配面板宽度，不再重排文本
- [x] 文本 / Markdown / 旧版 .doc 的抽出文本统一放在顶部 320px 滚动窗口
- [x] GIF / APNG / 动态 WebP 走原始文件流，预览会动（不再用静态缩略图）
- [x] EXE / DLL / LNK 等预览图标按 256 px 提取，列表仍用 64 px
- [x] 空格开合预览
- [x] 显示简介：大小、图像尺寸、位置、创建/修改时间、只读、符号链接
- [x] 查看占用进程（Restart Manager）、系统属性

### 额外能力（Finder 没有）
- [x] 进程管理器、端口进程、磁盘清理、卸载器
- [x] 内嵌 Rust 服务（无独立进程）

---

## 2. P0：把「能用」拉到「日常主力」

### 2.1 系统级拖入 / 拖出（L）

**现状**：只接受应用内部拖拽（`isInternalDrag` 校验自定义 MIME）；`tauri.conf.json` 中 `dragDropEnabled: false`；没有 `DoDragDrop` / `startDrag`。从资源管理器拖文件进来无响应，拖出去也不支持。

> 阻碍：Windows 上 Tauri 的 `dragDropEnabled` 与 HTML5 拖拽互斥。开启后才能收到 `onDragDropEvent` 的外部路径，但内部拖拽会失效，所以需要先把 `FileGrid` / `FileList` / `Sidebar` / `Pane` 的内部拖拽改成指针事件实现，再接原生拖入；拖出需要 `IDataObject` + `CF_HDROP`（或 `tauri-plugin-drag`）。工作量独立于本轮其他项。

- [x] 技术验证：启用 Tauri 原生 drag-drop（`getCurrentWebview().onDragDropEvent`），确认内部 HTML5 拖拽仍可用；不可行则改走 Win32 OLE
- [x] 外部拖入：识别 `CF_HDROP` / 文件 URL，落到当前文件夹或悬停的文件夹，复用 `dropPaths` 与冲突对话框
- [x] 外部拖出：用 `IDataObject` + `CF_HDROP` 实现 `DoDragDrop`，或接入 `tauri-plugin-drag`
- [x] 拖出语义：同盘默认移动、跨盘默认复制，按住 Ctrl/Shift 切换
- [x] 操作中心显示进度，支持取消；失败给出明确错误
- [x] 禁止把文件拖进只读归档（沿用 `isArchivePath` 提示）

**涉及**：`src/lib/dnd.ts`、`src/hooks/useDropTarget.ts`、`src-tauri/tauri.conf.json`、Rust 侧新增 drag 模块

**验收**：Explorer → Oriel 拖入复制/移动成功；Oriel → 桌面/微信/邮件拖出成功；内部拖拽无回归。

---

### 2.2 标签页（M）

**现状**：`tauri.conf.json` 只有一个 `main` 窗口；没有标签页、没有 `Ctrl+N` 新窗口。双窗格解决的是并排对照，不是多位置切换。

- [x] 状态模型：`tabs: TabState[]` + `activeTabId`，每个标签持有 path / history / historyIndex / view / sort / selected
- [x] 标签栏组件（位于工具栏上方），显示文件夹名 + 关闭按钮，溢出横向滚动
- [x] `Ctrl+T` 新建（复制当前路径）、`Ctrl+W` 关闭（只剩一个时提示）、`Ctrl+Tab` / `Ctrl+Shift+Tab` 切换
- [x] 中键关闭
- [x] 关闭脏状态：若标签有运行中的传输，提示确认
- [x] 重启恢复：最近标签列表写入 localStorage（可配置关闭）
- [x] 拖拽排序（指针事件实现，避开原生 drop 与 HTML5 拖拽互斥）

**涉及**：`src/store/explorer.ts`（navigate / history）、`src/components/TitleBar.tsx`、新增 `src/components/TabBar.tsx`

**验收**：多标签各自保留历史与视图；关闭/切换不丢选中；快捷键与焦点行为正确。

---

### 2.3 删除可撤销（M）

**现状**：`pushUndo` 只覆盖重命名、批量重命名、传输；移到废纸篓后只能去废纸篓页手动恢复。

- [x] `performRemove` 删除后拿到回收站条目 id（按 `originalPath` 匹配），压入 Undo：`还原 N 项`
- [x] `Ctrl+Z` 触发恢复，恢复后重新选中这些路径
- [x] 新建文件/文件夹、移动（已有）纳入同一 Undo 栈
- [x] Undo 栈上限与文案统一（当前 20 条）
- [x] 无法撤销时（如回收站已清空）提示原因，不静默失败

**涉及**：`src/store/explorer.ts`（`performRemove` / `pushUndo` / `undo`）、`src/lib/api.ts`、`src-tauri/crates/oriel-core`（回收站返回 id）

**验收**：Delete → Ctrl+Z 文件回到原位置；清空回收站后 Ctrl+Z 给出明确提示。

---

### 2.4 索引搜索（L）

**现状**：`search.rs` 按文件名/路径子串流式遍历，无索引、无内容、无元数据条件；全盘搜索受时间预算限制，可能截断。

- [x] 第一阶段：搜索面板增加元数据条件（类型、修改时间、大小），仍走现有 walk
- [x] 筛选交互：二级菜单（类型 / 修改时间 / 大小），类型支持多选，勾选后菜单保持打开
- [x] 类型判定修正：`.ts` 不再归入视频（TypeScript 文件），视频仍可用 `ext:ts` 精确查找
- [x] 第二阶段（spike）：评估 Windows Search（OLE DB `ISearchQueryHelper`）与 USN Journal + SQLite 自建索引（结论见 `docs/search-index-spike.md`）
- [x] 查询语法：`kind:image`、`ext:pdf`、`size:>10mb`、`date:>2025-01-01`，与自由文本可组合
- [x] 结果排序：名称匹配优先、路径匹配其次；保留路径与高亮
- [x] 网络位置 / 未索引盘自动回退到现有 walk
- [x] 性能目标：10 万文件首屏 < 300 ms；输入防抖 150–250 ms（实测：单目录 10 万文件首屏约 110 ms；99,391 文件树首屏 3–5 ms、全量 90–250 ms；防抖 200 ms。用 `scripts/bench-search.mjs` 复测）

**涉及**：`src-tauri/crates/oriel-core/src/search.rs`、`src-tauri/crates/oriel-service/src/routes`、`src/components/Toolbar.tsx`、`src/store/explorer.ts`

**验收**：同关键词下索引结果不慢于现有 walk 且更完整；元数据条件结果正确；断网/无索引盘不报错。

---

## 3. P1：组织、元数据与系统集成

### 3.1 标签（Tags，L，产品决策项）
- [ ] 本地标签库（SQLite 或 JSON sidecar），键为 `卷 ID + 相对路径`，重命名/移动时跟随
- [ ] 颜色圆点显示在列表行与网格项，侧边栏新增「标签」分区
- [ ] 按标签过滤 / 多标签交集；右键「标签…」赋色
- [ ] 明确限制：资源管理器与其他应用看不到（私有实现），需在设置中说明
- [ ] 提供导出/导入，避免锁死在应用内

### 3.2 显示简介补全（M）
- [ ] 权限与所有者（ACL）、共享状态
- [ ] 打开方式 / 默认应用（读注册表 `UserChoice`）
- [ ] 文件夹递归大小（复用 `requestFolderSizes`）
- [ ] 备注、文件属性（隐藏/系统/只读）可修改
- [ ] 多选时显示共同父目录与总大小（已有基础）

### 3.3 常用文件操作（M）
- [x] 复制副本（Duplicate，自动 `name (1)`）
- [ ] 创建快捷方式（`IShellLink`，`.lnk`）
- [ ] 锁定 / 解锁（只读属性统一入口）
- [ ] 批量重命名模板：`前缀 + 序号`、查找替换、大小写转换（现有对话框基础上）

### 3.4 系统集成（M–L）
- [ ] 连接服务器（SMB，`WNetAddConnection2`）+ 凭据管理 + 断开
- [ ] 网络浏览（工作组/计算机列表）
- [ ] 安全推出可移动磁盘（`DeviceIoControl`）
- [ ] 共享面板（`ShellExecute` 的 share 动词或系统属性页）
- [ ] 「发送到」子菜单（读 `SendTo` 目录）

---

## 4. P2：视图、交互与细节

### 4.1 视图
- [ ] 分栏视图（Miller columns）：`ViewMode` 增加 `"column"`，多列虚拟滚动，复用 `api.list`
- [ ] 画廊视图：大图 + 胶片条 + 全屏幻灯片，复用预览面板的媒体渲染
- [ ] 排序选项：文件夹置顶开关、按扩展名/应用/日期分组
- [ ] 视图选项：图标间距、文字大小、标签位置、显示项目信息、计算所有大小

### 4.2 键盘与输入
- [x] 输入即选（type-ahead）
- [x] Shift + 方向键扩选；Home / End / PageUp / PageDown
- [x] `Ctrl+Shift+G` 前往文件夹（与 `Ctrl+L` 并存）
- [x] `Ctrl+O` 打开、`Ctrl+D` 复制副本、`Ctrl+Y` 快速查看
- [x] 内联重命名（替代弹窗，Esc 取消、Enter 提交）

### 4.3 Windows 式项目复选框（S–M）
> 对应 Windows 资源管理器「项目复选框」，不改动默认交互，仅在设置中开启。

- [x] 设置 → 浏览 →「显示项目复选框」，默认关闭
- [x] 网格 / 列表左上角复选框，开启后常显（选中项标蓝）
- [x] 点击复选框只切换选择、不打开；Shift + 点击做范围选择
- [x] 与 `selected` / 底部选择栏 / 右键菜单完全同步
- [x] 空白点击清除选择；`Ctrl+A` 全选
- [x] 复选框命中区 15×15 px（可通过 CSS 放大），不阻断双击打开

**涉及**：`src/components/FileGrid.tsx`、`src/components/FileList.tsx`、`src/store/explorer.ts`、`src/components/settings/SettingsBrowsing.tsx`

### 4.4 其它细节
- [ ] 框选（rubber band）、拖拽自动滚动
- [ ] 侧边栏拖拽排序、添加自定义文件夹、分区显隐
- [ ] 窗口位置/大小恢复、全屏、多显示器
- [ ] 拖拽幽灵图与动画曲线
- [ ] 路径栏每一段可拖拽 / 右键

---

## 5. 明确不做（或延后）

- [ ] Tags 跨应用互操作、别名语义、包（bundle）、资源分支、`.DS_Store` 兼容
- [ ] AirDrop、iCloud Drive、Time Machine
- [ ] Spotlight / Quick Look 插件生态、Services 菜单
- 说明：以上依赖 macOS 内核与生态，私有实现无法与他应用互通，投入产出比低。
- [ ] 多窗口（原生）：先做应用内标签页；多窗口涉及 zustand 状态与 localStorage 跨窗口同步，等标签页稳定后再评估。

---

## 6. 里程碑建议

### M1 · 可用性闭环（目标 0.2.0，粗估 3–4 周）
- [x] 系统级拖入 / 拖出（2.1）— 平台限制，需先替换内部拖拽，见该节说明
- [x] 标签页（2.2）
- [x] 删除可撤销（2.3）
- [x] 内联重命名 + 输入即选（4.2）
- [x] 项目复选框（4.3，可与 M1 并行）

### M2 · 组织与检索（目标 0.3.0，粗估 4–5 周）
- [x] 索引 / 元数据搜索（2.4，第一阶段与查询语法）
- [ ] 标签（3.1）
- [ ] 显示简介补全（3.2）
- [ ] 复制副本 / 快捷方式 / 锁定（3.3）

### M3 · 视图与系统集成（目标 0.4.0，粗估 4–6 周）
- [ ] 分栏视图 / 画廊视图（4.1）
- [ ] 连接服务器 / 网络浏览 / 安全推出（3.4）
- [ ] 视图选项与侧边栏自定义（4.1 / 4.4）

> 工作量为主观粗估，按单人并行开发计算，不含设计与返工。

---

## 7. 单项完成定义（DoD）

- [ ] 功能开关有默认值，且写入偏好并在设置页可改
- [ ] 键盘可达、焦点可见、文案为中文
- [ ] `npm run typecheck` 通过
- [ ] `npm run build` 通过
- [ ] 新增/更新 Playwright 脚本覆盖主路径与至少一个边界
- [ ] 大目录（≥ 5 万项）不引入主线程长任务（单次阻塞 < 50 ms）
- [ ] 不影响虚拟归档路径与 shell 集成
- [ ] 更新 `docs/release-notes/vX.Y.Z.md` 对应条目
