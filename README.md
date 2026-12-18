# dsh-interactive-svg-preview

面向 DeepSeek Harness（DSH）右侧栏的本地 SVG 预览插件。它把自包含 SVG 作为独立文档加载并运行 SVG 自己的脚本，默认保持不透明来源沙箱，同时提供损坏修复、自加载渲染入口、编辑/导出/缩放/查找，以及必须逐项确认的高级权限模式。

- 当前版本：`0.3.0`
- 类型：DSH 本地 profile bundle（纯浏览器端插件；无独立服务、CLI、配置项或运行时第三方依赖）
- 目标系统：Windows、macOS、Linux 上的 DSH Web / Desktop（Chromium/Electron）
- 宿主契约：`engines.dsh: ^0.3.0-rc.3`；按已安装的 DSH `0.3.0-rc.4` 文档预览与工作区 Remote 契约核对
- 验证环境：Windows 11 + Chrome `158.0.8127.108`、Node v24.22.3、Python 3.12.14、Playwright 1.66.0；Node 逻辑 `28/28`、真实 Chromium `36/36`、离线检查 `182/182` 通过（详见[验证报告](verification/REPORT.md)）
- macOS 与 Linux 已配置在 CI 真实 Chromium 矩阵中，但未在本机执行

## 1. 项目解决什么问题

DSH 内置图片查看器通过 `<img src="blob:…">` 显示 SVG。这是静态图片上下文，SVG 文件自己的内联脚本、事件处理和动画控制不会执行，所以带按钮、主题切换、动效开关或关系图节点的 SVG 看起来能显示，却点不动。

本插件把完整的 `.svg` / `.svgz` / `.svg.gz` 文档放进独立的 `sandbox` iframe，让 SVG 自带的 CSS、SMIL、Web Animations、内联脚本和指针/键盘事件正常运行。默认只授予 `allow-scripts` 且故意省略 `allow-same-origin`，因此 SVG 位于不透明来源，不能访问 DSH 父页面、同源存储或工作区文件。

在默认只读预览之上，插件还解决三类真实使用问题：

- 轻微损坏的 SVG（截断、缺闭合标签、裸 `&`、非法字符、编码问题等）先尝试自动修复；修复失败会明确提示，不会让宿主崩溃或留下空白 iframe。
- 除了 `bytes` 和 `text`，提供遵循 DSH `renderer` 交付契约的自加载入口，统一走同一套修复与渲染流程。
- 提供显式开启的编辑、导出、缩放、查找，以及按需确认的同源存储/Cookie/父页面/跨窗口高级权限；默认权限绝不静默放宽。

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

> 唯一有意的行为变化来自 0.3.0 要求：原损坏 XML 显示 Chromium 原生解析错误页；现在先尝试自动修复，无法修复时显示可读错误提示。

## 2. 主要功能

### 2.1 默认可交互预览

- 支持 `.svg`、`.svgz`、`.svg.gz`；旧提供方仍为默认查看方式 **交互式 SVG**。
- 在 `sandbox="allow-scripts"` iframe 中执行 SVG 自己的脚本、动画和事件；`window.origin` 为 `"null"`，读取 `parent.document` 抛 `SecurityError`。
- 不注入样式或脚本到原始输入，不把 SVG 标记移入 DSH 页面 DOM；卸载或替换内容时释放 Blob URL。
- 原有错误提示文案、提供方 ID、加载模式、iframe 名称/标题/标记和沙箱保持兼容。

### 2.2 自动修复损坏 SVG

- 合法 SVG 不进修复路径，仍按原字节直通。
- 常见修复：错配/缺失闭合标签、截断属性值与标签、未加引号属性、裸 `&`、XML 非法控制字符、根外垃圾文本、`script`/`style` 中未保护的 `<` 或 `&`、UTF-8/GB18030 编码回退；UTF-16 合法字节保留原样。
- 修复后再次校验并用 `DOMParser('image/svg+xml')` 确认；仍失败时显示“SVG 文档已损坏，自动修复失败，无法显示。”，不创建 iframe/Blob URL。
- 修复成功会显示提示条，导出使用修复后的 UTF-8 内容；原输入对象不被修改。

### 2.3 多种内容交付模式

所有模式进入同一套“准备 → 校验/修复 → Blob → 工具栏/iframe”流程：

- `content.kind === "bytes"`：`Uint8Array`、`ArrayBuffer`、字节视图均支持，视图会尊重 `byteOffset`/`byteLength`。
- `content.kind === "text"`：按 UTF-8 编码后进入同一流程。
- `content.kind === "renderer"`：新增独立提供方 `dsh-interactive-svg-preview/svg-renderer`（标题 **交互式 SVG（自加载）**，`loading:'renderer'`、`priority:'builtin'`）。它通过 DSH `remote.workspaceFiles.readBytes(sessionId, path, {}, signal)` 读取文件，调用 `content.loaded(version)` / `content.failed()`，错误界面提供调用 `content.reload()` 的“重试”。
- 其他未知 `content.kind` 安全降级为“当前文件不是可读取的 SVG 字节内容。”，不会崩溃或显示空白 iframe。

### 2.4 编辑、导出、缩放条与查找

这些能力位于查看器的 React 层，默认仍是只读预览：

- **编辑**：点击“编辑”显式进入源码编辑模式，提示修改不会写回源文件。“应用到预览”重新校验/修复后更新 iframe；“还原原始”清除所有内存编辑；“退出编辑”丢弃未应用草稿。应用或还原编辑会重置已放宽权限。
- **导出 SVG**：用当前内容（原始、修复后或编辑后）创建 `image/svg+xml;charset=utf-8` Blob，通过临时 `<a download>` 触发浏览器下载；下载后撤销导出 URL。插件不直接写工作区。
- **缩放条**：`−`、25%–400% 滑块、`+`、当前百分比和“100%”重置；以视口 border-box 为基准缩放舞台并提供滚动，不把 SVG 替换成位图。
- **查找**：点击“查找”打开面板，支持实时匹配、`n/m` 计数、上一个/下一个（Enter/Shift+Enter）、Escape 关闭。只搜索可见文本节点（跳过 `script`/`style`），使用 `CSS.highlights` 高亮。
- 查找桥仅在查找打开时注入**派生预览副本**，通过随机令牌校验 `postMessage`；关闭查找即恢复原字节副本。导出不包含桥或权限转发脚本。

### 2.5 显式高级权限模式

默认只授予 `allow-scripts`。只有点击工具栏 **权限**、逐项勾选并点击 **应用并重新加载** 后，沙箱才会变化：

| 权限选项 | 追加的 sandbox 标志 | 获得的能力 | 权限成本 / 风险 |
|---|---|---|---|
| 默认（未勾选） | 无 | SVG 内联脚本、动画、自身 DOM 交互 | 不透明来源；不能访问 localStorage、Cookie、父页面或跨窗口脚本 |
| 同源与存储 / Cookie / DSH 父页面访问 | `allow-same-origin` | localStorage、IndexedDB、未设 HttpOnly 的 Cookie（经转发）、DSH 父页面 DOM、同源 Web 接口、同源窗口 | **高风险**：SVG 与 DSH 页面同源；与 `allow-scripts` 一起可访问 `frameElement` 并尝试移除沙箱，等价于在 DSH 页面执行脚本；不能把权限收窄到单个 API |
| 跨窗口脚本（要求同时开启同源权限） | `allow-popups` | `window.open` 与同源弹窗/新窗口脚本通信 | **高风险**：可打开新窗口；不授予 `allow-popups-to-escape-sandbox`，但同源模式下沙箱不再能约束恶意 SVG |

- 勾选先进入 pending，不立即改变当前 iframe；跨窗口复选框在同源未勾选时禁用且逻辑拒绝单独提交。
- 放宽生效后持续显示 `role="alert"` 高风险提示，按钮变为“权限（已放宽）”；“恢复默认隔离”撤销全部标志并重新加载。
- 切换文件、应用/还原编辑会自动恢复默认 `allow-scripts`，不继承之前的信任。
- 浏览器不在 `blob:` 文档上暴露 Cookie；插件只在同源权限生效时向派生预览注入转发脚本，把 `document.cookie` 及可用的 `cookieStore` 转发到 DSH 父页面的 HTTP Cookie jar。HttpOnly Cookie 仍不可见，SameSite/隐私策略仍由浏览器与 DSH 决定。

## 3. 安装方法

### 环境要求

- 可运行的 DeepSeek Harness（DSH）`0.3.0-rc.3` 及以上、兼容 `0.3.0-rc.4` 契约的 Chromium/Electron DSH Web 或 Desktop。
- 运行时需要标准 `Blob`、`URL.createObjectURL`、`TextEncoder`/`TextDecoder`、`DOMParser`；gzip/SVGZ 路径另需 `DecompressionStream`。
- 运行时不需 `npm install` 或构建；`dist` 是可选发布附件，不属于运行时依赖。

### 从本地源码目录安装（开发/调试）

1. 打开 DSH 的 **插件 / Plugins → 添加插件 / Add plugin**。
2. 选择完整插件目录的绝对路径，例如 `<你的项目目录>/plugins/dsh-interactive-svg-preview`。
3. 按 DSH 返回的结果启用或重启。旧 SVG 标签若仍停留在旧查看方式，请关闭重开，或在“打开方式”中选择 **交互式 SVG**。
4. 也可以调用 `plugin_manager({ action: "install_bundle", target: "<插件目录绝对路径>" })` 安装同一本地 bundle。

### 从发布包安装（运行版附件）

1. 解压 `dist/dsh-interactive-svg-preview-0.3.0.zip`（SHA-256 见 `dist/SHA256SUMS`）。
2. 在 DSH 的“添加插件”中选择解压后含 `package.json` 的 `dsh-interactive-svg-preview` 目录；或在具备 `plugin_manager` 工具的环境执行：

```js
plugin_manager({
  action: "install_bundle",
  target: "<解压后 dsh-interactive-svg-preview 目录的绝对路径>",
});
```

发布包包含 7 个运行时包文件和根目录 `LICENSE`，不包含 `verification/` 或项目文档。

### 卸载

在 DSH 插件管理器中停用或卸载 `dsh-interactive-svg-preview` 即回到内置查看器。插件不修改 DSH 安装目录、不写回工作区源文件；导出是浏览器下载，卸载不会删除已下载文件。

## 4. 使用方法

### 打开文件与基础交互

1. 在 DSH 右侧栏文件树中打开 `.svg`、`.svgz` 或 `.svg.gz` 文件。默认查看器是 **交互式 SVG**；图片、代码、纯文本等内置查看方式仍可在“打开方式”中选择。
2. 直接操作 SVG 自己的控件。以 [`verification/fixtures/school-home.svg`](verification/fixtures/school-home.svg) 为例，主题切换、动效暂停、节点选中、键盘 T/M/Escape/Enter/空格均由该 SVG 自己实现。
3. 工具栏提供缩放条、**查找**、**编辑**、**导出 SVG**、**权限**。默认只读，不点击新增工具不会改变原始字节。
4. “打开方式”中还会看到 **交互式 SVG（自加载）**，它使用 DSH `renderer` 交付模式自行读取文件；旧入口的默认选择不受影响。

### 编辑与导出

1. 点击 **编辑**，在源码框中修改 SVG；点击 **应用到预览** 后重新校验/修复并渲染。无效草稿显示错误并保留编辑区。
2. 点击 **还原原始** 丢弃内存编辑；点击 **退出编辑** 丢弃未应用草稿并回到只读预览。
3. 点击 **导出 SVG** 下载当前显示内容。编辑只作用于本次预览和导出，不会写回源文件，也没有跨会话持久草稿。

### 缩放与查找

- 拖动缩放滑块或使用 `−` / `+`，范围为 25%–400%；点击“100%”重置。缩放不会把 SVG 转换为位图。
- 点击 **查找** 后输入文本，使用按钮或 Enter/Shift+Enter 在匹配项间移动，按 Escape 或“关闭”退出。查找只搜索可见文本节点，不搜索属性。

### 有权限依赖的 SVG

1. 打开依赖 localStorage、Cookie、DSH 父页面或 `window.open` 的 SVG（样例：[`permissions-storage.svg`](verification/fixtures/permissions-storage.svg)）。
2. 默认 `sandbox="allow-scripts"` 下这些能力被拒绝；点击 **权限** 阅读成本说明。
3. 勾选“同源与存储 / Cookie / DSH 父页面访问”并点击 **应用并重新加载**。需要跨窗口脚本时，再勾选“跨窗口脚本”并再次应用。
4. 工具栏下方会出现持续高风险提示；点击 **恢复默认隔离** 撤销全部放宽并重新加载。切换文件或应用/还原编辑也会恢复默认隔离。

### 常见问题

- **打开后仍是旧的静态图片？** 关闭旧标签后重新打开文件，或在“打开方式”里选择“交互式 SVG”。
- **脚本依赖 DSH 权限吗？** 默认不需要也不会获得；需要同源/Cookie/父页面/弹窗的 SVG 必须由用户显式开启对应权限。
- **为什么修改后文件内容没变？** 编辑只作用于当前预览/导出，不写回源文件。
- **为什么某些损坏文件仍打不开？** 修复仅针对常见轻度损坏；无法修复时会显示明确错误，并可用代码/纯文本查看方式读取原文件。

## 5. 输入输出示例

### 5.1 最小自包含交互 SVG

输入（与 [`verification/fixtures/minimal-click.svg`](verification/fixtures/minimal-click.svg) 一致）：

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" data-clicked="false">
  <rect width="320" height="180" fill="#eef2f7"/>
  <g id="toggle" role="button" tabindex="0" style="cursor:pointer">
    <rect x="60" y="55" width="200" height="70" rx="16" fill="#0891b2"/>
    <text id="label" x="160" y="98" text-anchor="middle" fill="white">点我</text>
  </g>
  <script><![CDATA[
    const root = document.documentElement;
    const toggle = document.getElementById('toggle');
    const label = document.getElementById('label');
    function flip() {
      const clicked = root.getAttribute('data-clicked') !== 'true';
      root.setAttribute('data-clicked', String(clicked));
      label.textContent = clicked ? '已点击' : '点我';
    }
    toggle.addEventListener('click', flip);
    toggle.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
    });
  ]]></script>
</svg>
```

在 DSH 右侧栏中的实际输出/行为：

- 出现标题为 `交互式 SVG 预览` 的 iframe，`name="dsh-sidebar-interactive-svg"`、`sandbox="allow-scripts"`、`data-interactive-svg-preview="true"`。
- iframe 内为 `image/svg+xml` 文档，SVG 根元素；初始文字“点我”。真实鼠标点击后文字变“已点击”，Enter/空格可来回切换，`data-clicked` 随之变化。
- `window.origin === "null"`；从 SVG 内读取 `parent.document` 会抛 `SecurityError`。
- 卸载/替换预览时撤销对应 Blob URL；本样例不触发修复提示。

### 5.2 内置夹具输入与预期输出

| 输入 | 内容/路径 | 在预览中的预期输出 |
|---|---|---|
| `.svg` 普通字节 | `minimal-click.svg`、`school-home.svg`、`modern-content.svg` | 默认沙箱 iframe 正常渲染并响应鼠标/键盘交互；合法 SVG 无修复提示 |
| 轻微损坏 SVG | `broken.svg`、`repairable-truncated.svg`、`repairable-dirty.svg` | 显示修复提示条；iframe 根为 `svg`，无 `parsererror`；修复后内容可导出 |
| gzip/SVGZ | 任意 `.svgz` / `.svg.gz`（测试中用 gzip 压缩的 `modern-content.svg`） | 解压后渲染并交互，导出为合法 SVG；无效 gzip 显示“无法解压 SVGZ 文件：压缩数据无效。” |
| 文本内容 | `{ kind: "text", text: "<svg …>" }` | UTF-8 编码后进入同一预览/工具栏流程 |
| renderer 内容 | `{ kind: "renderer", revision }` + 宿主 `loadSvg` | 读取完成后显示 SVG 并回报 `content.loaded(version)`；revision 变化重载；失败显示错误并可重试 |
| 权限依赖 SVG | `permissions-storage.svg` | 默认：storage/Cookie/parent 被拒绝；显式开启同源后三个探针为 `ok`，再开启跨窗口可打开弹窗 |
| 现代 SVG 内容 | `modern-content.svg` | 未知命名空间元素/属性保留，`foreignObject`、CSS、Web Animations/SMIL、指针与键盘交互正常 |

### 5.3 错误与边界输入输出

| 输入 | 输出/边界 |
|---|---|
| 空字节或空文本 | 显示“SVG 文件内容为空。”；不创建 iframe/Blob URL |
| 有效非 SVG XML、HTML、随机二进制 | 显示“当前文件不是可识别的 SVG 文档。”；不按 HTML 执行 |
| 未声明命名空间等无法修复的损坏 SVG | 显示“SVG 文档已损坏，自动修复失败，无法显示。”；无空白 iframe、无宿主异常 |
| 未知 `content.kind` / 非法 data | 显示“当前文件不是可读取的 SVG 字节内容。”；安全降级 |
| `URL.createObjectURL` 失败 | 显示“无法创建交互式 SVG 的文档地址。”；不泄漏 URL |
| 解压后超过 64 MiB 的 SVGZ | 显示“解压后的 SVG 文件过大（上限 64 MiB）。” |
| 被权限拒绝的同源数据 | 默认访问 `parent.document` 抛 `SecurityError`，localStorage/Cookie 不可用；只有显式开启权限并应用后才变为可用 |

### 5.4 `renderer` 提供方输入/输出示意

宿主可通过独立提供方 `dsh-interactive-svg-preview/svg-renderer` 选择自加载模式。组件接收 `content: { kind: "renderer", revision, loaded, failed, reload }` 和宿主注入的 `loadSvg`，`loadSvg` 返回 `{ content: { kind: "bytes", data }, version }` 或 `{ content: { kind: "text", text }, version }`；预览成功后调用 `loaded(version)`，失败时调用 `failed()` 并显示错误/重试。自动测试使用相同接口的模拟 Remote 覆盖该流程；真实 DSH 自加载入口切换未在本机单独验证。

## 6. 兼容性与安全边界

### 6.1 目标系统与验证范围

| 目标 | 本次情况 |
|---|---|
| Windows 11 | 已实测：Node 逻辑 `28/28`、真实 Chromium `36/36`、离线 `182/182`；安装后还在运行中的 DSH Web GUI 打开修复夹具验证了 `image/svg+xml`、根 `svg`、`parsererror=0`、默认 `allow-scripts`、`origin="null"` 与 `parent` 的 `SecurityError` |
| Linux | 已加入 `ubuntu-latest` 真实 Chromium CI 矩阵；本机未执行 |
| macOS | 已加入 `macos-latest` 真实 Chromium CI 矩阵；本机未执行 |

运行代码只用标准 Web API，没有 `node:*`、`fs`、`path` 或平台分支。除 Windows 外未在本机实测；CI 配置存在但不等于已通过。renderer 自加载入口的自动测试使用同签名模拟 Remote/loader，未在真实 DSH 中单独切换该提供方做端到端验证。

### 6.2 安全边界与宿主要求

- **默认模式**：`sandbox="allow-scripts"`、不透明来源、无 `allow-same-origin`；SVG 不能读取 DSH 父页面、localStorage、Cookie 或工作区文件。插件不发起网络请求；沙箱不是网络防火墙，SVG 自身对外部绝对 URL 的请求仍受浏览器策略约束。
- **放宽模式**：同源权限使 SVG 成为 DSH 源上的完全信任脚本，可读取/改写父页面 DOM、localStorage、脚本可读 Cookie 及该源可访问的 DSH Web 接口（受宿主登录会话、CSRF/CSP 等策略限制），可移除自己的沙箱并刷新；跨窗口权限还允许 `window.open`。不要在未信任该 SVG 来源时开启。
- 查找桥和权限转发脚本仅注入派生副本，不回写原始字节或编辑草稿；导出仍使用原始/修复/编辑内容。
- **宿主要求**：权限本身由用户在 DSH 预览的“权限”面板显式获取；Cookie 转发仅能访问 DSH 源中脚本可读的 Cookie（HttpOnly 不可见）；`renderer` 自加载需要 DSH `remote` / `remote.workspaceFiles` 服务与会话文件读取授权；导出需要浏览器允许下载。插件不申请操作系统权限、浏览器扩展权限或额外网络权限。
- **版本/运行要求**：DSH `0.3.0-rc.3` 及以上（按 `0.3.0-rc.4` 契约核对）；gzip/SVGZ 需要 `DecompressionStream`；`CSS.highlights` 不可用时查找计数/滚动仍可用，但没有可视高亮。

### 6.3 仍不支持的内容与操作

- 修复只覆盖常见轻度损坏；未声明命名空间、外部 DTD/实体、严重语义损坏、私有二进制包装、加密/压缩混用等会明确失败或拒绝，不保证修复后与作者原意完全一致。
- 不支持相对路径的外部脚本、样式、图片、字体、ES 模块与 import map 打包/内联；仍是自包含 SVG 范围。
- 非 SVG 内容不按 HTML 执行；未知 `content.kind` 只做安全降级。
- 编辑不写回工作区，没有版本历史、撤销栈、格式化、补全或持久草稿；导出受浏览器下载策略影响。
- 查找只搜索文本节点，不搜索 XML 属性名/值；只做字面量、不区分大小写匹配。
- 权限不能细分为 localStorage 或某个 DSH API；同源即完全信任。跨窗口不授予逃逸到外部站点权限；HttpOnly Cookie 不可访问。
- SVGZ 只支持 gzip，解压后上限 64 MiB；普通未压缩 SVG 不应用该插件上限（仍受 DSH 文件大小限制）。
- SVG 2/未来元素和 CSS/动画由浏览器实际支持决定，未知元素可能被忽略；不同 Chromium 版本或字体环境外观不同。
- macOS/Linux 未在本机运行；真实 DSH 的 renderer 自加载入口未单独切换验证，均待对应环境确认。

## 7. 项目结构、验证与构建

### 项目结构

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
    ├── REPORT.md                          # 0.3.0 验证结果、平台、实机复核与权限成本
    ├── fixtures/
    │   ├── school-home.svg                # 原完整样例（字节未改）
    │   ├── minimal-click.svg              # 最小交互样例
    │   ├── broken.svg                     # 原损坏夹具（现在走修复路径）
    │   ├── modern-content.svg             # 现代 SVG/未知命名空间/foreignObject
    │   ├── repairable-truncated.svg       # 截断属性与未闭合标签
    │   ├── repairable-dirty.svg           # 未加引号属性、裸 &、错位关闭、尾部垃圾
    │   └── permissions-storage.svg        # 存储/Cookie/父页面/弹窗探针
    ├── artifacts/{modern-content,repaired-preview,permissions-enabled}.png
    ├── evidence/results.json              # 脱敏实测汇总与安装后 DSH 复核
    ├── tests/
    │   ├── harness.mjs                    # 测试专用 React hooks/DOM 适配器
    │   ├── plugin.test.mjs                # Node 逻辑回归
    │   └── browser.test.mjs               # 真实 Chromium 端到端
    └── scripts/{verify.py,build_release.py}
```

运行时 `client.js` 收敛为唯一浏览器端实现，按职责分区：内容/编码与地址解析 → XML 扫描与修复 → 统一准备与模式加载 → 查找/权限桥 → Blob 生命周期 → 工具栏组件。发布包不包含 `verification/`。

### 离线检查

```powershell
$env:VERIFY_NODE = '<node.exe>'
python verification/scripts/verify.py
```

检查必需文件/夹具哈希与 XML 预期失败、PNG 尺寸/元数据、证据计数与安装后 DSH 复核字段、包导出/版本/7 个运行时文件、默认/放宽沙箱静态约束、修复/renderer/工具栏/权限 UI 字符串、README 章节与链接、CI 矩阵、`.gitattributes`、Python/JS 语法与无缓存残留。

### 逻辑测试

```powershell
node verification/tests/plugin.test.mjs
```

覆盖双提供方注册与释放、旧字节/文本/视图、gzip/64 MiB 上限、损坏修复（错配/截断/脏属性/控制字符/GBK/不可修复）、renderer 加载/重载/失败/重试/缺失 loader、workspace 地址与模拟 Remote、Blob 生命周期和原错误提示。

### 真实 Chromium 测试

```powershell
npm install --no-save --no-package-lock playwright@1.66.0
npx playwright install chromium
node verification/tests/browser.test.mjs
```

已有可用 Chromium 时可改用 `PLAYWRIGHT_CDP_URL` 连接本机 CDP（本机使用 Chrome 158），也支持 `CHROME_PATH`、`PLAYWRIGHT_MODULE`、`DSH_PROFILE_DIR`。覆盖旧鼠标/键盘交互与完全沙箱、现代 SVG、文本/gzip/UTF-16/XML prolog、修复夹具与不可修复样例、模拟 renderer、只读导出、编辑应用/校验/导出/还原、缩放条、查找高亮/跳转/关闭、默认权限拒绝、同源存储/Cookie/父页面、跨窗口弹窗、撤销和内容切换重置。

### 跨平台 CI 与发布构建

[`.github/workflows/verify.yml`](.github/workflows/verify.yml) 在 `ubuntu-latest`、`windows-latest`、`macos-latest` 上执行离线检查、Node 逻辑测试、Playwright Chromium 真实浏览器测试并上传截图；全部通过后由独立 job 生成发布附件。macOS/Linux 未在本机执行。

```powershell
python verification/scripts/build_release.py
```

脚本读取 `package.json` 版本/`files` 白名单，在 Git 忽略的 `dist/` 中生成确定性 zip 并清理旧版本归档：

- `dist/dsh-interactive-svg-preview-0.3.0.zip`：7 个运行时包文件 + 根 `LICENSE`（共 8 个）。
- `dist/dsh-interactive-svg-preview-0.3.0-source-with-evidence.zip`：源码、全部夹具/截图/测试与报告（29 个文件）。
- `dist/SHA256SUMS`：当前两个归档的 SHA-256。

发布包当前保留在本地 `dist/`，因 `.gitignore` 忽略 `dist/` 而不随普通 Git 提交上传；需要作为 GitHub Release 附件或强制纳入版本控制时单独处理。

## 8. 许可证

本项目采用 [MIT License](LICENSE)。
