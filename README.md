# dsh-interactive-svg-preview

面向 DeepSeek Harness（DSH）右侧栏的本地 SVG 预览插件。它把自包含 SVG 作为可执行内联脚本的文档加载，在保持默认沙箱隔离的同时，提供损坏修复、自加载渲染入口、编辑/导出/缩放/查找，以及必须逐项确认的高级权限模式。

- 当前版本：`0.3.0`
- 类型：DSH 本地 profile bundle（纯浏览器端插件；无独立服务、CLI、配置项或运行时第三方依赖）
- 目标系统：Windows、macOS、Linux 上的 DSH Web / Desktop（Chromium/Electron）
- 宿主契约：按已安装的 DSH `0.3.0-rc.4` 文档预览/工作区 Remote 契约只读核对；`engines.dsh` 仍声明 `^0.3.0-rc.3`
- 本次本机实测：Windows 11 + Chrome `158.0.8127.108`；离线检查、Node 逻辑测试、真实 Chromium 测试和发布构建均通过（详细数量见[验证报告](verification/REPORT.md)）
- macOS 与 Linux 已配置为真实 Chromium CI 测试矩阵，但当前 Windows 工作区无法在本机执行它们

## 1. 功能与兼容目标

DSH 内置图片预览通过 `<img>` 显示 SVG，不执行 SVG 自己的脚本。本插件把完整的 SVG 文档放进独立的 `sandbox` iframe，让 SVG 自带的 CSS、SMIL、Web Animations、内联脚本和事件处理正常运行。默认不放宽任何权限，也不修改传入的原始字节。

以下既有对外契约保持不变：

| 项目 | 保持的值 |
|---|---|
| 客户端模块 ID | `dsh-interactive-svg-preview` |
| 旧文档提供方 ID | `dsh-interactive-svg-preview/svg` |
| 旧提供方加载模式 | `loading: 'bytes-complete'`、`wrap: false`、`priority: 'extension'` |
| 默认标题 | `交互式 SVG` |
| 既有 iframe 标识 | `name="dsh-sidebar-interactive-svg"`、`title="交互式 SVG 预览"`、`data-interactive-svg-preview="true"` |
| 默认沙箱 | 恰好 `allow-scripts`，不含 `allow-same-origin` |
| 包导出 | `.` → `index.js`、`./client` → `client.js`、语言资源与图标导出不变 |
| 既有提示文案 | 非字节内容、准备中、无法创建文档地址、空内容、非 SVG、gzip 无效/过大等错误文本保持不变 |
| 默认预览内容 | 合法 `.svg` / `.svgz` 字节仍逐字节进入 Blob；只有点击新增工具或显式开启权限后才会产生衍生文档或放宽沙箱 |

> 唯一有意的用户可见行为变化来自本阶段明确要求：原先损坏 XML 会显示 Chromium 原生解析错误页；现在会先尝试自动修复。无法修复时显示可读错误提示，不再显示解析错误页。

## 2. 快速开始

### 安装

需要可运行的 DSH 和完整插件目录 [`plugins/dsh-interactive-svg-preview`](plugins/dsh-interactive-svg-preview)。运行时不需要 `npm install` 或构建。

1. 打开 DSH 的 **插件 / Plugins → 添加插件 / Add plugin**。
2. 选择插件目录的绝对路径，例如 `<你的项目目录>/plugins/dsh-interactive-svg-preview`。
3. 按 DSH 返回的结果启用或重启。旧 SVG 标签若仍停留在旧查看方式，关闭重开或在“打开方式”中选择 **交互式 SVG**。
4. 也可用 `plugin_manager({ action: "install_bundle", target: "<插件目录绝对路径>" })` 安装同一个本地 bundle。

停用或卸载插件即回到 DSH 内置查看器。卸载不会清理浏览器下载目录里的导出文件；插件不会写回工作区源文件。

### 使用

- 打开 `.svg`、`.svgz` 或 `.svg.gz`；默认查看器仍是 **交互式 SVG**，内置的图片、代码、纯文本查看方式仍可从“打开方式”选择。
- 预览工具栏提供：缩放条（25%–400%）、**查找**、**编辑**、**导出 SVG**、**权限**。
- 在“打开方式”中还会看到一个单独的 **交互式 SVG（自加载）** 入口，它使用 DSH `loading: 'renderer'` 契约自行读取文件；旧入口的加载方式和默认选择不受影响。

可复现样例位于 [`verification/fixtures`](verification/fixtures)：

- [minimal-click.svg](verification/fixtures/minimal-click.svg)：原最小交互样例；
- [modern-content.svg](verification/fixtures/modern-content.svg)：SVG 2、CSS、未知命名空间、`foreignObject`、指针/键盘与动画；
- [broken.svg](verification/fixtures/broken.svg)、[repairable-truncated.svg](verification/fixtures/repairable-truncated.svg)、[repairable-dirty.svg](verification/fixtures/repairable-dirty.svg)：损坏修复样例；
- [permissions-storage.svg](verification/fixtures/permissions-storage.svg)：存储、Cookie、父页面与跨窗口权限探针。

真实浏览器验证截图见[修复后预览](verification/artifacts/repaired-preview.png)和[权限启用状态](verification/artifacts/permissions-enabled.png)。

## 3. 新增能力与兼容说明

### 3.1 自动修复轻微损坏的 SVG

`prepareBytes` / `prepareText` 现在先做只读校验，再尝试修复，最后用浏览器 `DOMParser('image/svg+xml')` 验证修复结果。**合法 SVG 不进入修复逻辑，仍按原始字节直通。**

已覆盖并可复现的损坏：

| 情况 | 处理 |
|---|---|
| 缺失闭合标签、结束标签不匹配或层级错位 | 按栈自动补齐；错位关闭时先闭合内层再处理匹配的外层 |
| 文件截断在属性值、开始标签或正文中 | 补齐引号、`>` 和所有未闭合标签；未带引号的属性会补成双引号 |
| 根元素前的垃圾、根元素后的多余文本 | 丢弃 SVG 根之外的非法文本；保留合法文档内容 |
| 裸 `&`、XML 非法控制字符、非法 BOM/孤立代理项 | 裸 `&` 转义为 `&amp;`；删除 XML 1.0 不允许的控制字符并修正编码 |
| 声明为 UTF-8 但字节不是合法 UTF-8 | 依次尝试声明的编码、UTF-8、GB18030；仍失败则用替换字符并重新编码为 UTF-8 |
| UTF-16 BOM / 无 BOM 的 UTF-16 排列 | 解码检查后保留原始字节（合法时），必要时重新编码为 UTF-8 |
| `script`/`style` 内的裸 `<` 或 `&` | 包入 CDATA 后继续校验 |
| 修复后仍不合法（例如未声明的命名空间前缀） | 不渲染空白 iframe，不创建 Blob URL，显示“SVG 文档已损坏，自动修复失败，无法显示。” |

修复成功后会在工具栏下方显示明确提示：“原 SVG 存在结构、字符或编码问题，已自动修复后预览；导出使用修复后的内容。”导出使用修复后的 UTF-8 字节。原输入字节/对象不被修改；`broken.svg`、两个可修复夹具与非法字符、GBK 回退都有 Node 和真实浏览器测试。

### 3.2 兼容其他内容交付模式（包括 `renderer`）

所有模式在 `usePreparedContent` 中收敛，再进入同一套 `prepare` → Blob URL → 工具栏/iframe 流程：

- `bytes`：`Uint8Array`、`ArrayBuffer`、`DataView` 与其他视图；保留原有标准字节路径。
- `text`：UTF-8 编码后进入同一流程。
- `renderer`：新增独立文档提供方 `dsh-interactive-svg-preview/svg-renderer`，其定义使用 `loading: 'renderer'`、`priority: 'builtin'`、标题 **交互式 SVG（自加载）**。它通过 DSH 的 `remote.workspaceFiles.readBytes(sessionId, path, {}, signal)` 读取完整字节，解析 `dsh-resource://file/session/<id>/<path>` 地址，成功后调用 `content.loaded(version)`，失败调用 `content.failed()`，错误界面提供调用 `content.reload()` 的“重试”。
- 旧提供方 `dsh-interactive-svg-preview/svg` 的 `loading: 'bytes-complete'` 完全不变，且仍注册在先，所以 `.svg` / `.svgz` 的默认选择不回归。
- 旧入口的组件也接受宿主注入的 `loadSvg`；在具备 workspace Remote 时，即使未来 DSH 把 `renderer` 内容直接送入旧入口也能统一处理。没有 Remote 时给出明确错误，不抛出到宿主。
- 其他未知的 `content.kind`（例如未来的 `image-set`）安全降级为既有提示“当前文件不是可读取的 SVG 字节内容。”；不会因未知模式崩溃或显示空白 iframe。

> 安装阶段已将 `dist` 中的 0.3.0 发布包安装到测试环境的运行中 DSH profile，并从 Web GUI 实际打开 `repairable-truncated.svg`，确认插件版本、修复提示、SVG 文档类型和默认 iframe 隔离。`renderer` 自加载入口按 DSH Remote 契约实现，其 Remote 交互由自动测试中的同签名模拟 loader 覆盖；未在真实 DSH 中单独切换该提供方做端到端验证。

### 3.3 编辑、导出、缩放条与查找

这些能力全部位于查看器的 React 层，**默认只读不变**；只有用户显式操作时才改变派生预览：

- **编辑**：点击工具栏“编辑”进入明确标注的编辑模式，显示 SVG 源码 `textarea` 和提示“修改只作用于当前预览与导出，不会写回源文件”。
  - “应用到预览”先重新校验/修复草稿，再替换内存中的派生内容并重建 iframe；无效草稿显示红色可读错误并保留编辑区。
  - “还原原始”丢弃所有已应用的编辑并回到本次输入的初始派生状态；“退出编辑”丢弃未应用草稿并恢复只读预览。应用编辑后导出的是编辑后的内容。
  - 应用/还原编辑会**重置已放宽的权限**，避免对旧内容授予的信任被新脚本继承。
- **导出 SVG**：点击即用当前显示内容（修复后或编辑后）创建 `image/svg+xml;charset=utf-8` Blob，通过临时 `<a download>` 触发浏览器下载；下载完成后撤销导出 URL。默认只读导出与原始字节一致，修复后导出合法闭合文档，编辑后导出编辑文本。插件不直接写工作区或 DSH 文件系统；若宿主/浏览器禁用下载，导出不会落盘。
- **缩放条**：`−`、25%–400% 范围滑块、`+`、当前百分比和“100%”重置。以视口 border-box 为基准缩放舞台并在外层提供滚动，避免滚动条改变基准导致抖动；SVG 仍由同一 iframe 承载，不替换为位图。
- **查找**：点击“查找”才打开查找栏，支持输入实时匹配、上一/下一匹配（按钮或 Enter/Shift+Enter）、Escape 关闭和 `n/m` 计数；只匹配可见文本节点（跳过 `script`/`style`），使用浏览器 `CSS.highlights` 非破坏性高亮，不插入 `<mark>` 节点。为了在不放宽默认沙箱的情况下读取 iframe 文本，查找打开时会对**派生预览副本**在根元素开头注入一个受 `postMessage` 随机令牌约束的查找桥，并重新加载预览；关闭查找即移除桥并恢复原字节副本。启用同源权限时，桥和权限转发代码会按需合并注入。查找不会修改导出字节。

### 3.4 显式高级权限模式：默认绝不静默放宽

插件默认仍只用 `sandbox="allow-scripts"`。只有用户点击工具栏 **权限**、在面板中逐项勾选并点击 **应用并重新加载** 后，iframe 的 `sandbox` 才会变化：

| 权限选项 | 追加的 sandbox 标志 | 获得的能力 | 权限成本 / 风险 |
|---|---|---|---|
| 默认（未勾选） | 无 | SVG 内联脚本、动画、自身 DOM 交互 | SVG 为不透明来源；不能访问 localStorage、Cookie、父页面或跨窗口脚本 |
| 同源与存储 / Cookie / DSH 父页面访问 | `allow-same-origin` | localStorage、IndexedDB、未设 HttpOnly 的 Cookie（经下文转发）、DSH 父页面 DOM 与同源 Web 接口、同源窗口 | **高风险**：SVG 与 DSH 页面同源；可与 `allow-scripts` 一起访问 `frameElement` 并尝试移除沙箱，等价于在 DSH 页面执行脚本；可读写 DSH 源内脚本可访问的数据与接口，插件无法把权限收窄到单个 API |
| 跨窗口脚本（同时要求开启同源权限） | `allow-popups` | `window.open` 及同源弹窗/新窗口脚本通信 | **高风险**：允许创建新窗口；插件不授予 `allow-popups-to-escape-sandbox`，但同源模式下已不能把沙箱当作对恶意 SVG 的隔离边界 |

实现和提示规则：

- 默认 `sandboxFor({sameOrigin:false,popups:false})` 为 `'allow-scripts'`；权限勾选先进入 pending 状态，不影响当前沙箱；只有点击“应用并重新加载”才提交。跨窗口复选框在同源未勾选时被禁用，逻辑也拒绝单独提交它。
- 只要放宽生效，工具栏下方持续显示红色 `role="alert"` 高风险提示，工具栏按钮变为“权限（已放宽）”。权限面板和 UI 都说明所需标志、能访问的内容与“移除沙箱”的完全信任性质；“恢复默认隔离”会撤销所有标志并重新加载。
- 切换文件、应用编辑或还原原始内容会自动恢复到默认 `allow-scripts`，不会继承之前的权限。
- **Cookie 特别说明**：浏览器对 `blob:` 文档不暴露 Cookie（即使同源），而 `allow-same-origin` 已授予同源能力。插件仅在放宽生效时向派生预览注入一个权限转发脚本，把该 SVG 的 `document.cookie` 读写转发到 DSH 父页面的 HTTP Cookie jar（并在存在时转发 `cookieStore`）。因此 SVG 可以读写 DSH 同源内**脚本可访问的** Cookie；`HttpOnly` Cookie 仍不可见，`SameSite`/第三方/隐私策略仍由浏览器与 DSH 决定。该转发属于同源完全信任模式的一部分，不是更细粒度的 Cookie API 授权。
- 仍需用户/宿主满足的前提：用户必须能在 DSH 界面中点击权限控件；DSH 页面本身必须处于有效的 Web 会话/源；工作区文件读取仍需 DSH 的会话授权。插件不申请操作系统权限、浏览器扩展权限或额外网络权限，也不存在“静默自动提权”的后台开关。

### 3.5 放宽后的安全边界与宿主要求

- **默认模式**：`sandbox="allow-scripts"`、不透明来源、无 `allow-same-origin`；SVG 不能读取 `parent.document`、localStorage、Cookie 或工作区文件。测试覆盖默认状态下的 `SecurityError` 与空 Cookie/无存储，以及 localStorage、父页面、弹窗在默认模式下不可用。
- **放宽模式**：同源权限使 SVG 成为 DSH 源上的完全信任脚本。它可以读取/改写父页面 DOM、localStorage、父页面可读 Cookie；可以调用该源可访问的 DSH Web 接口（取决于 DSH 登录会话、CSRF/CSP 等宿主策略）；可以移除自己的沙箱并刷新。跨窗口权限还允许打开新窗口。**不要在未信任该 SVG 来源时开启。**
- 查找桥和权限转发脚本仅在需要时注入**派生副本**，不会回写原始字节或编辑草稿；导出仍使用原始/修复/编辑内容，不包含这些注入脚本。
- 插件本身不发起外部网络请求，也不注入宿主全局变量；查找桥是用随机令牌校验 `postMessage` 的最小内联脚本。沙箱不是网络防火墙：SVG 自己对外部绝对 URL 的请求仍受浏览器策略约束。
- 渲染器自加载路径需要的宿主权限/服务：DSH 的 `remote` 与 `remote.workspaceFiles` 服务；读取范围与失败码由 DSH workspace 文件权限和大小上限决定。插件只读，不新增写文件接口。
- 运行要求：支持标准 `Blob`、`URL.createObjectURL`、`TextEncoder`/`TextDecoder`、`DOMParser`、`DecompressionStream`（仅 gzip/SVGZ 路径使用）的 Chromium/Electron DSH。`CSS.highlights` 不可用时查找计数和滚动仍可用，但没有可视高亮；当前目标 Chromium 158 支持它。

### 3.6 仍不支持的内容与操作边界

- **修复不是 XML 解析器/渲染器**：只做常见、轻度损坏的最佳努力修复。未声明命名空间前缀、外部 DTD 实体、严重语义破坏、私有二进制包装、加密/压缩混用等情况会明确修复失败或显示原始错误；不保证修复后与作者原意完全一致。
- **不是资源打包器**：相对路径的外部脚本、样式、图片、字体、ES 模块、import map 不从工作区读取和内联；自包含 SVG 之外的依赖仍失败。
- **非 SVG 不执行**：有效非 SVG XML、HTML、随机二进制不会当作 HTML 运行，仍显示“不是可识别的 SVG 文档”。
- **不写回源文件**：编辑仅作用于当前预览/导出的内存副本；没有保存回工作区的 Host 写接口。导出受浏览器下载许可与下载目录设置影响。应用编辑后没有持久草稿，关闭/切换会丢失未导出的编辑。
- **不提供超出上述权限的宿主能力**：不能选择性地只授予 localStorage、某个 DSH API 或某类 Cookie；同源就是同一套完全信任。弹窗不保证能逃逸沙箱到外部站点，也不授予 `allow-popups-to-escape-sandbox`；外部 URL 的跨窗口行为取决于浏览器/站点策略。不能访问 HttpOnly Cookie。
- **SVGZ 仍只有 gzip**（不支持 zlib/Brotli 等），解压输出上限 64 MiB（普通未压缩 SVG 不受该插件上限限制，受 DSH 文件大小上限限制）；需要 `DecompressionStream`，缺失时显示明确提示。
- **交付模式边界**：`bytes`、`text`、`renderer` 已支持；未知未来类型退化为既有“非字节”提示。`renderer` 的实际 DSH Remote 接入需要宿主具备 workspaceFiles 读取能力，独立浏览器 harness 的模拟 Remote 不等于真实 DSH 端到端验证。
- **编辑/查找/诊断边界**：没有代码补全、格式化、撤销栈、保存/另存工作区、多文件依赖编辑；查找只覆盖文本节点，不搜索 XML 属性名/值，不区分大小写以外的正则或全词搜索；修复提示不列出每一个修复细节。
- **兼容性范围**：SVG 2/未来元素和 CSS/动画由浏览器的实际支持决定，未知元素可能被忽略；不同 Chromium 版本/字体环境外观可能不同。当前没有真实 macOS/Linux 本机结果，CI 配置已加入但需由远端执行确认。

## 4. 项目结构

```text
.
├── README.md                              # 本文件
├── LICENSE / .gitignore / .gitattributes  # MIT、忽略规则、LF/二进制属性
├── .github/workflows/verify.yml           # Windows/macOS/Linux 测试矩阵与发布 job
├── plugins/dsh-interactive-svg-preview/   # 运行时本地 bundle（7 个文件）
│   ├── package.json                       # 版本 0.3.0；公开导出/DSH 清单/files 白名单
│   ├── index.js                           # 空 Host apply，保留包主入口
│   ├── client.js                          # 唯一浏览器端实现：修复、模式、工具栏、权限
│   ├── cordis.patch.yml                   # Host 插入行
│   ├── icon.svg
│   └── locale/{zh,en}.json
└── verification/
    ├── REPORT.md                          # 0.3.0 验证结果、平台与权限成本
    ├── fixtures/
    │   ├── school-home.svg                # 原完整样例（字节未改）
    │   ├── minimal-click.svg              # 原最小样例
    │   ├── broken.svg                     # 原损坏夹具（现在走修复路径）
    │   ├── modern-content.svg             # 现代 SVG/未知命名空间/foreignObject
    │   ├── repairable-truncated.svg       # 新增：截断属性与未闭合标签
    │   ├── repairable-dirty.svg           # 新增：未加引号属性、裸 &、错位关闭、尾部垃圾
    │   └── permissions-storage.svg        # 新增：存储/Cookie/父页面/弹窗探针
    ├── artifacts/{modern-content,repaired-preview,permissions-enabled}.png
    ├── evidence/results.json              # 脱敏实测汇总与环境
    ├── tests/
    │   ├── harness.mjs                    # 测试专用 React hooks/DOM 适配器
    │   ├── plugin.test.mjs                # Node 逻辑回归
    │   └── browser.test.mjs               # 真实 Chromium 端到端
    └── scripts/{verify.py,build_release.py}
```

- `client.js` 内部按职责分区：内容/编码与地址解析 → XML 扫描与修复 → 统一准备与模式加载 → 查找/权限桥 → Blob 生命周期 → 工具栏/视图组件。原 `status()`、`sourceOf()`/`toBytes()`、`prepare`、`useSvgFrame` 仍作为公共实现，未拆成更多运行时文件。
- 在 0.2.0 合并的基础上，本轮没有恢复已删除的重复包 README 或旧检查脚本；`harness.mjs` 只增补 `useRef`、`useCallback` 与最小 DOM diff，使编辑/缩放/权限交互可在真实浏览器里被稳定驱动。

## 5. 验证与构建

运行时不需要构建；以下验证资产不进入精简运行时包。

### 离线检查

```powershell
$env:VERIFY_NODE = '<node.exe>'
python verification/scripts/verify.py
```

检查必需文件/夹具哈希与 XML 预期失败、当前 PNG 尺寸/无元数据、证据计数与覆盖项、包导出/版本/7 个运行时文件、默认/放宽沙箱静态约束、修复/renderer/工具栏/权限 UI 字符串、README 链接、CI 矩阵、`.gitattributes`、Python/JS 语法与无缓存残留。

### 逻辑测试

```powershell
node verification/tests/plugin.test.mjs
```

覆盖注册与双提供方、旧字节/文本/视图、gzip/64 MiB 上限、损坏修复（错配/截断/脏属性/控制字符/GBK/不可修复提示）、renderer 加载/重载/失败/重试/缺失 loader、workspace 地址与 Remote 读取、Blob 生命周期、原错误提示。

### 真实 Chromium 测试

```powershell
npm install --no-save --no-package-lock playwright@1.66.0
npx playwright install chromium
node verification/tests/browser.test.mjs
```

已有可用 Chromium 时可改用 `PLAYWRIGHT_CDP_URL` 连接本机 CDP（本机使用 Chrome 158）；也支持 `CHROME_PATH`、`PLAYWRIGHT_MODULE`、`DSH_PROFILE_DIR`。真实浏览器测试覆盖旧鼠标/键盘交互与完全沙箱、现代 SVG、文本/gzip/UTF-16/XML prolog、三类损坏夹具与不可修复样例、模拟 renderer 成功/失败/重载/无 loader、只读导出、编辑应用/校验/导出/还原、缩放条、查找高亮/跳转/关闭、默认权限拒绝、同源存储/Cookie/父页面、跨窗口弹窗、撤销和内容切换重置权限，以及空/非 SVG/非法输入。

本机结果：**Node 28/28、真实浏览器 36/36**（证据见 [`verification/evidence/results.json`](verification/evidence/results.json)）。测试使用真实 `client.js` 与真实 Chromium iframe。安装阶段另在运行中的 DSH Web GUI 复核了 0.3.0 默认交互预览；renderer 自加载入口未在真实 DSH 中单独切换验证，其 Remote 交互由 harness 的模拟 loader 覆盖。

### 跨平台与发布构建

[`.github/workflows/verify.yml`](.github/workflows/verify.yml) 在 `ubuntu-latest`、`windows-latest`、`macos-latest` 上执行离线检查、Node 逻辑测试、Playwright Chromium 真实浏览器测试与截图上传；三者通过后独立 job 生成发布附件。**本次只能在 Windows 本机实际运行，macOS/Linux 仅配置为 CI，不能声称已在本机通过。**

```powershell
python verification/scripts/build_release.py
```

脚本读取 `package.json` 版本/`files` 白名单，在 Git 忽略的 `dist/` 中生成确定性 zip 并清理旧版本归档：

- `dist/dsh-interactive-svg-preview-0.3.0.zip`：7 个运行时包文件 + 根 `LICENSE`（共 8 个）。
- `dist/dsh-interactive-svg-preview-0.3.0-source-with-evidence.zip`：源码、全部夹具/截图/测试与报告。
- `dist/SHA256SUMS`：当前两个归档的 SHA-256。

## 6. 许可证

本项目采用 [MIT License](LICENSE)。
