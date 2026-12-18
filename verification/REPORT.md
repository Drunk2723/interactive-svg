# dsh-interactive-svg-preview 0.3.0 验证报告

- 验证日期：2026-12-18（Asia/Shanghai）
- 被测包：`dsh-interactive-svg-preview@0.3.0`
- 项目根目录：当前仓库根目录（原始请求中的项目路径占位符未填具体值）
- 目标系统：Windows、macOS、Linux 上的 DSH Web / Desktop（Chromium/Electron）
- 宿主契约核对：已安装的 DSH `0.3.0-rc.4` 文档预览/工作区 Remote 源码（只读核对；后续安装阶段仅更新 profile 与本地版本化安装目录，未修改 DSH 安装目录）

## 1. 结论

**0.3.0 的四项新增能力均已实现并有可复现样例、自动测试和真实 Chromium 证据；旧的 `.svg` / `.svgz` 默认加载与沙箱行为未回归。**

- 损坏 SVG：原 `broken.svg` 与新增截断、脏数据夹具在 Node 和 Chromium 中走修复路径并实际渲染；不可修复的命名空间样例显示可读 `role="alert"`，无 iframe、无 Blob URL。
- 交付模式：旧提供方仍为 `dsh-interactive-svg-preview/svg` + `loading:'bytes-complete'`；新增 `dsh-interactive-svg-preview/svg-renderer` + `loading:'renderer'`。模拟 DSH Remote 的字节加载、版本回报、revision 变化重载、失败/重试、缺少 loader 和未知 kind 均通过。
- 查看器工具：默认仍只读；显式编辑/校验/应用/还原、真实浏览器下载导出、25%–400% 缩放与重置、查找计数/上下跳转/CSS Highlights 高亮均通过真实交互测试。
- 权限：默认 `sandbox="allow-scripts"` 仍无同源、无存储、无 Cookie、无父页面和弹窗；只有逐项勾选并点击“应用并重新加载”才启用 `allow-same-origin` / `allow-popups`。同源下的 localStorage、Cookie（经显式桥转发）、父页面 DOM/存储读写、弹窗与同源新窗口脚本均实测可用；撤销权限或切换内容会恢复默认沙箱。

本机实测环境为 Windows 11 + Chrome `158.0.8127.108`，Node v24.22.3、Python 3.12.14、Playwright 1.66.0。自动测试在独立真实浏览器 harness 中加载真实 `client.js`；安装阶段已将 `dist` 中的 0.3.0 发布包安装到运行中的 DSH profile，并从 Web GUI 实际打开修复夹具，确认默认交互预览与沙箱隔离。renderer 自加载入口的 DSH Remote 在 harness 中为同签名模拟，尚未在真实 DSH 中单独切换该提供方做端到端验证。macOS/Linux job 已配置在 CI 中但本机未执行，不能记为已实测通过。

## 2. 四项功能的实现位置

| 功能 | 主要实现 | 新增/更新的样例与检查 |
|---|---|---|
| 损坏修复 | `client.js`：`scanXml`、`repairSvgText`、`decodeMarkup`、`prepareSvgText`、`prepareBytes`；失败 `repairFailed` | `repairable-truncated.svg`、`repairable-dirty.svg`、原 `broken.svg`；Node 修复组与 Chromium 修复组 |
| 其他交付模式 | `client.js`：`usePreparedContent`、`normalizeLoadedResult`、`loadFromWorkspace`、`sessionFileFromAddress`；新增 renderer 提供方与两个 slot 的 `inject: () => ({loadSvg})` | 模拟 `loadSvg` 的 renderer 组、workspace Remote 单元测试、未知 kind 安全降级 |
| 编辑/导出/缩放/查找 | `client.js`：工具栏、`InteractiveSvgBody` 编辑/缩放/查找状态、`downloadSvg`、`findBridge`、`injectBridges` | 真实浏览器 download、编辑应用/还原、缩放条、查找组；`modern-content.svg`、`minimal-click.svg` |
| 显式权限 | `client.js`：`sandboxFor`、`permissionSummary`、权限面板、`permissionBridge`；同源/弹窗选项和撤销 | `permissions-storage.svg`；默认拒绝、同源存储/Cookie/父页面、弹窗、撤销与切换内容重置测试 |

## 3. 实际执行结果

### 3.1 离线检查

```powershell
$env:VERIFY_NODE = '<node.exe>'
python verification/scripts/verify.py
```

结果：**182/182 通过**。检查内容包括：当前版本/导出/DSH 清单/7 个运行时文件；旧提供方 `bytes-complete` 与新增 renderer 定义；默认 `allow-scripts` 与放宽标志只在显式分支；权限 UI 的“移除沙箱/无法收窄 API/恢复默认隔离”文案；修复/编辑/导出/缩放/查找控件；7 个夹具的 SHA-256/字节数、合法 XML 4 个、刻意损坏 3 个；权限夹具覆盖 localStorage、`document.cookie`、父页面与 `window.open`；3 张当前截图的尺寸/无元数据/无尾部数据；证据计数 28/28 与 36/36、安装后 DSH 实机复核字段、覆盖项和脱敏；README 必需章节、README/REPORT 链接；三系统 CI 矩阵；`.gitattributes`；Python/JS 语法和无缓存残留。

### 3.2 Node 逻辑测试

命令：`node verification/tests/plugin.test.mjs`

输出摘要：**tests 28，pass 28，fail 0**。覆盖：

- 旧提供方与 renderer 提供方的 ID、扩展名、`binaryExtensions`、`priority`、`loading`、`wrap`、标题、两个 slot 与释放回调。
- 旧字节逐字节透传和 `image/svg+xml` Blob、默认 `sandbox="allow-scripts"`、iframe 名称/标题/标记、输入对象不被修改、卸载撤销 URL、同字节新包装复用 URL、替换撤销旧 URL。
- 文本 UTF-8、`ArrayBuffer`、带偏移 `DataView` 的精确范围；gzip 解压；无效 gzip；解压超过 64 MiB 的明确错误和无 Blob URL。
- 错配/缺失闭合标签、截断属性值与标签、未加引号属性、裸 `&`、非法控制字符、GBK 回退重编码；不可修复 `<svg` 输入的 `repairFailed` 提示且无 URL。
- `renderer` 的 loader 结果、版本 `loaded()`、`failed()`、revision 变化重载与旧 URL 撤销；缺少 loader/拒绝/坏结果都调用 `failed()` 并显示可读提示；未知 kind 仍显示旧“非字节”提示。
- 使用 DSH `dsh-resource://file/session/<encoded>/<path>` 地址解析并传给 mocked `remote.workspaceFiles.readBytes(sessionId, path, {}, signal)`；`.svg` 扩展与 Remote 权限检查通过单元层验证。
- URL 创建抛错、压缩中途替换/卸载不创建/不泄漏 URL。

### 3.3 真实 Chromium 预览测试

命令（本机连接已有 Chrome CDP）：

```powershell
$env:PLAYWRIGHT_CDP_URL = "http://127.0.0.1:<debug-port>"
node verification/tests/browser.test.mjs
```

输出摘要：**tests 36，pass 36，fail 0**。主要实际观察：

| 测试组 | 实际结果 |
|---|---|
| 合约 | 两个提供方与两个 slot 存在；主定义仍 `loading:'bytes-complete'`、`priority:'extension'`，renderer 定义 `loading:'renderer'`、`priority:'builtin'` |
| 旧 SVG | 最小样例仍显示“点我”，真实鼠标点击/Enter/空格工作；`window.origin="null"`、`parent.document` 抛 `SecurityError`；默认无修复、编辑或权限警告；卸载撤销唯一 URL |
| 现代 SVG | 现代 fixture 的 unknown 命名空间、`feDropShadow`、`foreignObject` HTML 按钮、SVG 键盘控制、pointer、Web Animations/SMIL、CSS `paint-order`/`color-mix`/`@layer`/`:has()` 与 `structuredClone` 正常；截图 [modern-content.png](artifacts/modern-content.png) |
| 文本/gzip/编码 | 文本、gzip SVGZ 走同一 iframe 并交互；UTF-16LE BOM 与带 XML 声明/注释/DOCTYPE 的合法字节保持原样且无修复提示 |
| 修复 | `broken.svg`、`repairable-truncated.svg`、`repairable-dirty.svg` 均出现提示条且真实 iframe 根为 `svg`，无 `parsererror`，文本/圆形可见；截断属性恢复为 `stroke="#0f766e"`，脏数据中的 `&` 还原显示且尾部垃圾未进入文档；非法控制字符与 GBK 回退也修复；修复后可真实下载合法 SVG；截图 [repaired-preview.png](artifacts/repaired-preview.png) |
| 不可修复 | 未声明 `xlink` 前缀样例显示 `SVG 文档已损坏，自动修复失败，无法显示。`，无 iframe、无 Blob URL |
| renderer | 模拟 loader 返回字节后渲染原最小样例并回报 `version-1`；revision 2 返回文本后显示“第二版”并回报 `version-2`、旧 URL 已撤销；首版失败时 `failed=1`、显示错误和“重试”，revision 2 恢复；缺少 loader 显示明确提示且 no iframe；未知 kind 仍为旧提示 |
| 默认只读与导出 | 默认无编辑面板，sandbox 为 `allow-scripts`；点击导出产生 `minimal-click.svg` 的浏览器下载，字节逐字节等于原夹具；导出 URL 最终撤销，iframe URL 在卸载时撤销 |
| 编辑 | 点击“编辑”才显示源码编辑器/不写回提示；改“点我”为“编辑预览”并应用后，真实 iframe 文本与 Blob 字节都更新，导出下载为编辑文本；再次进入编辑后“还原原始”、退出恢复原文，编辑提示消失；非法 HTML 草稿显示“不是可识别的 SVG 文档”并保留编辑器 |
| 缩放 | 滑块 200% 后舞台 border-box 宽度精确为基准 2 倍、iframe `scale(2)`；放大到 225%、缩小回 200%、重置 100%/`scale(1)` 全部通过 |
| 查找 | 默认沙箱下打开查找，真实注入桥后输入 `SVG` 匹配至少 2 个文本节点，`CSS.highlights` 的 `dsh-find` 数量等于计数、当前高亮为 1；下一匹配从 1/N 到 2/N；导出字节仍是原 MODERN；关闭查找撤销桥 URL 并恢复原字节副本 |
| 权限默认 | `sandbox="allow-scripts"` 且无警告；探针显示 storage 非 ok、`parent` 为 `SecurityError`，Cookie 探针不得到 ok；权限面板初始均未勾选，popup 在未勾选同源时 disabled；面板明确显示 `allow-same-origin`、`allow-popups`、DSH、无法收窄到单 API、移除沙箱等文字 |
| 同源权限 | 勾选同源并应用后 sandbox 为 `allow-scripts allow-same-origin`；探针显示 storage/cookie/parent 均为 ok；点击写入按钮后父页面 localStorage、Cookie jar 和 `data-svg-parent-write` 均被真实写入；出现持续高风险警告 |
| 跨窗口 | 再勾选并应用跨窗口后 sandbox 为 `allow-scripts allow-same-origin allow-popups`；真实点击产生新窗口，标题为 `dsh-svg-popup-ok`，iframe 记录 `popup=opened`；截图 [permissions-enabled.png](artifacts/permissions-enabled.png) |
| 撤销/切换 | 点击“恢复默认隔离”后 sandbox 精确回到 `allow-scripts`、警告消失、探针再次为拒绝；切换为最小 SVG 后已放宽的同源权限自动复位，无警告 |
| 安全失败 | 空字节/空文本、非 SVG XML、HTML、随机二进制、未知 kind、非法 data、截断 gzip 和 URL 创建抛错都显示既有可读错误，无空白 iframe、无宿主异常 |

### 3.4 发布构建

```powershell
python verification/scripts/build_release.py
```

结果：**成功**。`dist/dsh-interactive-svg-preview-0.3.0.zip` 为 8 个文件（7 个包文件 + `LICENSE`），19098 字节，SHA-256 `d0aea06308bb791522277d6feed205a4ba0bf8e295323ee4a439dc97e96334a9`；`dist/dsh-interactive-svg-preview-0.3.0-source-with-evidence.zip` 为 29 个源文件；`dist/SHA256SUMS` 只列出当前两个归档。

运行时包由 `package.json` 的 `files` 白名单生成（7 个包文件 + `LICENSE`）；源码证据附件包含当前测试/夹具/三张截图/报告。脚本清理 `dist/` 中旧版本插件归档，不把验证资产放入运行时包；连续两次构建得到逐字节相同归档。

### 3.5 安装后实机复核

- 将 `dist/dsh-interactive-svg-preview-0.3.0.zip` 安装到运行中的 DSH profile 后，插件详情显示版本 `0.3.0`，组件状态为“运行中”；从 Web GUI 实际打开 `verification/fixtures/repairable-truncated.svg`。
- 父页面观测：iframe 名为 `dsh-sidebar-interactive-svg`、`sandbox="allow-scripts"`、`data-interactive-svg-preview="true"` 且可见；出现新版工具栏与自动修复提示条，无错误提示。
- iframe 内部观测：`document.contentType="image/svg+xml"`、根元素 `svg`、`parsererror` 数量 0、显示修复后的文字与圆形（`stroke="#0f766e"`）、`window.origin="null"`、访问父页面抛 `SecurityError`。
- 该项是安装后的默认交互提供方复核；renderer 自加载提供方仍由模拟 Remote/loader 的自动测试覆盖，未在真实 DSH 中单独切换验证。

## 4. 各目标系统兼容情况

| 目标 | 本机实际验证 | CI 配置 | 结论/限制 |
|---|---|---|---|
| Windows 11 | Node 24 + Chrome 158：Node 逻辑 28/28、真实 Chromium 36/36 | `windows-latest` 执行同一离线/逻辑/真实 Chromium 流程 | 已实测通过本报告场景 |
| Linux | 未在本机执行 | `ubuntu-latest`：安装 Playwright Chromium + 系统依赖后运行同一流程 | 代码只用 Web API、无平台分支；仍需远端 CI 运行确认 |
| macOS | 未在本机执行 | `macos-latest`：Playwright Chromium 运行同一流程 | 同上；字体与系统外观不在插件控制范围，需远端 CI 确认 |

四项目标能力的代码路径没有操作系统分支；但除 Windows 外的运行证据只能来自 CI，本次**不把未执行的 macOS/Linux job 记为通过**。renderer 自加载入口的真实 DSH Remote 读取与 DSH 宿主同源策略仍需在具体 DSH 配置中确认。

## 5. 放宽后的安全边界与宿主要求

### 默认安全边界（未授予权限）

- `sandbox="allow-scripts"`；没有 `allow-same-origin`、`allow-popups`、`allow-popups-to-escape-sandbox`。
- SVG 拥有不透明来源：`window.origin === "null"`；读取 `parent.document` 抛 `SecurityError`；localStorage 抛 `SecurityError`；`type="module"` 内部相对模块无法按工作区路径加载；弹窗与同源 Cookie 不可用。测试已覆盖默认 storage/parent 拒绝。

### 用户显式开启后的能力与成本

| 选项 | sandbox 增量 | SVG 获得的能力 | 明确成本 |
|---|---|---|---|
| 同源与存储 / Cookie / DSH 父页面访问 | `allow-same-origin` | localStorage/IndexedDB；经插件转发的 DSH 源 `document.cookie`；DSH 父页面 DOM/localStorage；同源 Web 接口与同源窗口 | SVG 等同 DSH 源上完全信任的脚本；可访问 `frameElement` 并移除沙箱、读写父页面和 DSH 会话可访问的接口；**不再具备针对恶意 SVG 的有效沙箱隔离** |
| 跨窗口脚本 | `allow-popups`（要求同源同时开启） | `window.open` 创建同源新窗口并执行跨窗口脚本 | 可打开新窗口；不授予 `allow-popups-to-escape-sandbox`，但在同源完全信任模式下不能依赖它防恶意脚本 |

### 获取方式

用户必须在 DSH 侧栏预览中打开“权限”面板，逐项勾选后点击“应用并重新加载”；只勾选但不应用不改变当前 sandbox。切换文件、应用/还原编辑、点击“恢复默认隔离”都会清除所有放宽标志并重新加载。无自动提权、无配置项默认放宽、无静默后台权限。

### Cookie 与宿主权限说明

- 浏览器的 `blob:` 文档不暴露 Cookie，即使已授予同源。插件在放宽生效时向**派生预览**注入权限转发脚本，将 `document.cookie` 和可用的 `cookieStore` 转发到 DSH 父页面 HTTP 文档的 Cookie jar；因此可读写 DSH 源中脚本可读 Cookie（HttpOnly 仍不可见，SameSite/隐私策略仍生效）。
- 这是同源完全信任成本的一部分，不能按 Cookie 名称或单个 DSH API 收窄。JS 可访问的 DSH Web 接口取决于 DSH 现有登录会话、CSP/CSRF 和宿主策略；插件不额外授予或绕过这些策略，也不申请操作系统或浏览器扩展权限。
- `renderer` 自加载需要 DSH 的 `remote` / `remote.workspaceFiles` 服务与会话授权；工作区读取仍受 DSH 文件权限、`maxFileBytes` 等宿主限制。插件不写工作区。
- 导出需要浏览器下载许可；若运行环境禁用下载，SVG 不会落盘。编辑只在内存中，不写回源文件。

## 6. 仍不支持的边界

- 修复不是通用 XML 修复器：仅覆盖常见轻度损坏；未声明命名空间、外部 DTD/实体、严重语义损坏、加密/二进制包装等会修复失败或按原错误拒绝。
- 不支持打包/解析相对路径的外部脚本、CSS、图片、字体、ES 模块与 import map；仍是自包含/绝对 URL 由浏览器自行处理的范围。
- 非 SVG 内容不按 HTML 执行。`content.kind` 只支持 `bytes`、`text`、`renderer`；未知模式退化为既有“非字节”提示。
- 编辑不保存回工作区、没有版本历史/撤销栈/格式化/补全；导出仅浏览器下载。查找只搜索文本节点，不搜索属性名/值，只做字面量、大小写不敏感匹配并依赖 `CSS.highlights` 可见高亮（不支持的旧浏览器仍可计数/滚动，但无高亮）。
- 权限不能细分为仅 localStorage 或某个 DSH API；同源即完全信任。跨窗口不授予逃逸到外部站点权限；HttpOnly Cookie 不可访问。
- gzip/SVGZ 继续限制为 gzip 与解压后 64 MiB；需要 `DecompressionStream`。
- macOS/Linux 真实运行与真实 DSH 应用内 renderer Remote 接入尚需相应环境/远端 CI 确认；本报告的 Windows harness 结果不外推到未执行的环境。

## 7. 复现入口

```powershell
$env:VERIFY_NODE = '<node.exe>'
python verification/scripts/verify.py
node verification/tests/plugin.test.mjs
$env:PLAYWRIGHT_CDP_URL = "http://127.0.0.1:<debug-port>"
node verification/tests/browser.test.mjs
python verification/scripts/build_release.py
```

证据索引：

- [测试与覆盖汇总](evidence/results.json)
- [现代 SVG 预览](artifacts/modern-content.png)
- [修复后预览（含提示条）](artifacts/repaired-preview.png)
- [显式放宽同源/弹窗权限后的界面](artifacts/permissions-enabled.png)
- [根 README](../README.md)
