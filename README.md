# dsh-interactive-svg-preview

面向 DeepSeek Harness（DSH）右侧栏的本地 SVG 预览插件。它把 SVG 作为独立文档预览，在默认 `sandbox="allow-scripts"` 的隔离环境中运行 SVG 自带的内容和交互。

- 当前版本：`0.4.0`
- 类型：DSH 本地 profile bundle（纯浏览器端插件；无独立服务、CLI、配置项或运行时第三方依赖）
- 安装要求：DSH `0.4.0-rc.2` 及以上
- 验证结果：离线检查 `182/182`、Node 逻辑测试 `28/28`、真实 Chromium 测试 `36/36`（详见[验证报告](verification/REPORT.md)）
- 对应发布说明：[v0.4.0 — Interactive SVG Preview](https://github.com/Drunk2723/interactive-svg/releases/tag/v0.4.0)

## 1. 项目解决什么问题

DSH 内置图片查看器把 SVG 当作静态图片显示，SVG 自带的 CSS、动画、内联脚本和指针/键盘交互不会完整运行。

本插件为右侧栏提供独立的 SVG 文档预览：默认使用 `sandbox="allow-scripts"` 隔离预览，支持 `.svg`、`.svgz`、`.svg.gz`，并运行 SVG 自带 CSS、SMIL/Web Animations、内联脚本及指针/键盘交互。旧的 `bytes-complete` 入口保持不变。

v0.4.0 提供的已发布能力包括：

- 默认隔离的交互式 SVG 预览；
- 自动修复轻微损坏的 SVG，不可修复时显示可读错误；
- 统一支持 `bytes`、`text`、`renderer` 内容交付，并提供独立“交互式 SVG（自加载）”入口；
- 显式编辑模式、SVG 导出、25%–400% 缩放条、文本查找与 CSS 高亮；
- 显式权限面板，默认不放宽权限。

本 README 只描述 v0.4.0 Release 说明列出的已发布能力；未在 Release 说明中列出的能力不属于本次发布承诺。

## 2. 主要功能

### 2.1 默认隔离预览

- 默认使用 `sandbox="allow-scripts"` 隔离预览。
- 支持 `.svg`、`.svgz`、`.svg.gz`。
- 运行 SVG 自带 CSS、SMIL/Web Animations、内联脚本及指针/键盘交互。
- 旧 `bytes-complete` 入口保持不变。

### 2.2 自动修复轻微损坏的 SVG

- 自动修复轻微损坏的 SVG，包括标签错配、截断、裸 `&`、非法字符、编码回退等。
- 不可修复时显示可读错误。
- 由于修复范围是“轻微损坏”，本版本不承诺修复任意损坏的 SVG。

### 2.3 多种内容交付模式

- 统一支持 `bytes`、`text`、`renderer` 内容交付模式。
- 提供独立入口 **交互式 SVG（自加载）**，用于 `renderer` 内容交付。
- 旧 `bytes-complete` 入口保持不变。

### 2.4 显式编辑、导出、缩放与查找

- **显式编辑模式**：支持“应用到预览”和“还原原始”。
- **SVG 导出**：导出当前预览的 SVG 内容。
- **缩放条**：缩放范围为 25%–400%。
- **文本查找**：支持文本查找与 CSS 高亮。

### 2.5 显式权限面板

- 默认不放宽权限。
- 只有逐项确认后，才启用同源存储/Cookie/DSH 父页面或跨窗口权限。
- 启用后持续显示高风险警告。
- 可恢复默认隔离。

## 3. 安装方法

### 环境要求

- 可运行的 DeepSeek Harness（DSH）`0.4.0-rc.2` 及以上。
- 运行时不需要安装依赖或构建。
- 安装时选择 `plugins/dsh-interactive-svg-preview` 目录。

### 从源码目录安装

1. 打开 DSH 的 **插件 / Plugins → 添加插件 / Add plugin**。
2. 选择完整插件目录的绝对路径，例如 `<你的项目目录>/plugins/dsh-interactive-svg-preview`。
3. 按 DSH 返回的结果启用或重启。已有 SVG 标签若仍停留在旧查看方式，请关闭重开，或在“打开方式”中选择 **交互式 SVG**。
4. 也可以调用 `plugin_manager({ action: "install_bundle", target: "<插件目录绝对路径>" })` 安装同一本地 bundle。

### 从发布包安装

GitHub Release v0.4.0 提供运行时包 `dsh-interactive-svg-preview-0.4.0.zip`、源码与验证材料包 `dsh-interactive-svg-preview-0.4.0-source-with-evidence.zip`，以及校验文件 `SHA256SUMS`。`dist/` 被 `.gitignore` 忽略且未纳入 Git；本地可执行 `python verification/scripts/build_release.py` 生成相同布局的产物。

1. 从 Release v0.4.0 下载 `dsh-interactive-svg-preview-0.4.0.zip` 并解压（可用同页 `SHA256SUMS` 校验）。
2. 在 DSH 的“添加插件”中选择解压后含 `package.json` 的 `dsh-interactive-svg-preview` 目录，或在具备 `plugin_manager` 工具的环境执行：

```js
plugin_manager({
  action: "install_bundle",
  target: "<解压后 dsh-interactive-svg-preview 目录的绝对路径>",
});
```

运行时发布包包含 7 个运行时包文件和根目录 `LICENSE`，不包含 `verification/` 或项目文档。

### 卸载

在 DSH 插件管理器中停用或卸载 `dsh-interactive-svg-preview`，即可回到内置查看器。

## 4. 使用方法

### 打开文件与基础交互

1. 在 DSH 右侧栏文件树中打开 `.svg`、`.svgz` 或 `.svg.gz` 文件。
2. 默认查看器为 **交互式 SVG**，在 `sandbox="allow-scripts"` 隔离预览中直接操作 SVG 自己的控件。
3. 预览工具栏提供缩放条、**查找**、**编辑**、**导出 SVG** 和 **权限**。
4. 在“打开方式”中选择 **交互式 SVG（自加载）** 可使用独立的 `renderer` 内容交付入口；旧 `bytes-complete` 入口保持不变。

### 编辑与导出

- 点击 **编辑** 进入显式编辑模式。
- 修改后点击 **应用到预览**；点击 **还原原始** 恢复初始内容。
- 点击 **导出 SVG** 导出当前预览的 SVG 内容。

### 缩放与查找

- 使用缩放条在 **25%–400%** 范围内调整预览缩放。
- 点击 **查找**，输入文本进行文本查找，匹配结果使用 CSS 高亮显示。

### 有权限依赖的 SVG

1. 默认权限面板不放宽权限。
2. 打开 **权限** 面板，逐项确认需要启用的同源存储/Cookie/DSH 父页面或跨窗口权限。
3. 确认后预览会持续显示高风险警告。
4. 点击 **恢复默认隔离** 可撤回已放宽的权限并恢复默认隔离。

## 5. 输入输出示例

### 5.1 最小交互 SVG

输入（与 [`minimal-click.svg`](verification/fixtures/minimal-click.svg) 一致）：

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

预期输出：

- 在 DSH 右侧栏中以 `sandbox="allow-scripts"` 隔离预览显示 SVG。
- 初始文字为“点我”；鼠标点击后变为“已点击”，指针/键盘交互由 SVG 自带脚本处理。

### 5.2 输入类型与预期预览

| 输入 | 示例/内容 | 预期结果 |
|---|---|---|
| `.svg` | [`minimal-click.svg`](verification/fixtures/minimal-click.svg)、[`school-home.svg`](verification/fixtures/school-home.svg) | 默认隔离预览，SVG 自带脚本和交互正常运行 |
| 现代 SVG 内容 | [`modern-content.svg`](verification/fixtures/modern-content.svg) | 运行 SVG 自带 CSS、SMIL/Web Animations、内联脚本及指针/键盘交互 |
| 轻微损坏 SVG | [`broken.svg`](verification/fixtures/broken.svg)、[`repairable-truncated.svg`](verification/fixtures/repairable-truncated.svg)、[`repairable-dirty.svg`](verification/fixtures/repairable-dirty.svg) | 自动修复后预览；不可修复时显示可读错误 |
| `.svgz` / `.svg.gz` | 支持的压缩 SVG 文件 | 支持预览 |
| 文本内容 | `bytes` / `text` 交付模式 | 统一接入预览 |
| `renderer` 内容 | `renderer` 交付模式 | 由独立入口 **交互式 SVG（自加载）** 加载并预览 |
| 权限依赖内容 | [`permissions-storage.svg`](verification/fixtures/permissions-storage.svg) | 默认不放宽权限；逐项确认后启用同源存储/Cookie/DSH 父页面或跨窗口权限 |

### 5.3 不可修复时的输出

| 输入 | 输出 |
|---|---|
| 无法修复的损坏 SVG | 显示可读错误，而不是将不可用内容作为正常预览展示 |

## 6. 兼容性与安全边界

### 6.1 验证结果

| 验证项 | 结果 |
|---|---|
| 离线检查 | `182/182` |
| Node 逻辑测试 | `28/28` |
| 真实 Chromium 测试 | `36/36` |

以上结果与已发布的 Release v0.4.0 说明一致。

### 6.2 权限与隔离

- 默认 `sandbox="allow-scripts"` 隔离预览，不启用额外权限。
- 权限面板默认不放宽；逐项确认后才启用同源存储/Cookie/DSH 父页面或跨窗口权限。
- 启用高级权限后，预览会持续显示高风险警告；点击“恢复默认隔离”可撤销放宽。
- 仅对信任的 SVG 启用高级权限。

### 6.3 发布范围

本版本发布内容以 Release v0.4.0 说明为准。修复针对轻微损坏，不承诺修复任意损坏；未在 Release 说明中列出的能力不属于 v0.4.0 发布承诺。

## 7. 项目结构、验证与构建

### 项目结构

```text
.
├── README.md                              # 本文件
├── LICENSE / .gitignore / .gitattributes  # MIT、忽略规则、LF/二进制属性
├── .github/workflows/verify.yml           # 验证与发布构建工作流
├── plugins/dsh-interactive-svg-preview/   # 运行时本地 bundle（7 个文件）
│   ├── package.json                       # 版本 0.4.0
│   ├── index.js
│   ├── client.js
│   ├── cordis.patch.yml
│   ├── icon.svg
│   └── locale/{zh,en}.json
└── verification/
    ├── REPORT.md                          # 验证报告
    ├── fixtures/                          # SVG 输入样例
    ├── artifacts/                         # 验证截图
    ├── evidence/results.json              # 验证结果汇总
    ├── tests/                             # Node 与 Chromium 测试
    └── scripts/{verify.py,build_release.py}
```

`dist/` 不在 Git 跟踪范围内，不包含在上面的项目结构提交中。

验证工作流定义在 [.github/workflows/verify.yml](.github/workflows/verify.yml)。

### 离线检查

```powershell
python verification/scripts/verify.py
```

验证结果：`182/182`。

### Node 逻辑测试

```powershell
node verification/tests/plugin.test.mjs
```

验证结果：`28/28`。

### 真实 Chromium 测试

```powershell
node verification/tests/browser.test.mjs
```

真实 Chromium 测试需要本机已有 Playwright 与 Chromium；验证结果：`36/36`。

### 本地构建与发布边界

```powershell
python verification/scripts/build_release.py
```

该命令生成 `dist/dsh-interactive-svg-preview-0.4.0.zip`、`dist/dsh-interactive-svg-preview-0.4.0-source-with-evidence.zip` 与 `dist/SHA256SUMS`。这些是本地构建输出，未纳入 Git；v0.4.0 Release 提供同名附件与 `SHA256SUMS`。

## 8. 许可证

本项目采用 [MIT License](LICENSE)。
