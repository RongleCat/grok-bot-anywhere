# macOS

状态：Current。主平台，绝大多数路径已实机验证。

## 前置条件

- macOS 14+（`.app` 最低 14.0；Swift Package 平台 `.macOS(.v14)`）。
- Xcode Command Line Tools（`xcode-select -p`）；Swift 6 工具链。
- Node >=22.13、npm。
- 可选：真实 Touch Bar 机型（验证 Touch Bar 交互）。

检查环境：

```sh
native/macos/scripts/check-environment.sh
```

## 从零构建

```sh
git clone --recurse-submodules <repo>
cd <repo>
npm run setup
npm run build
npm run build:native    # Swift 伴侣
npm run build:share     # 微信分享宿主和两份扩展模板
npm start
```

头像构建由 `build:native`/`build-avatar` 触发；它依赖 `vendor/bloub` submodule 与 `desktop/node_modules/esbuild`。

## 已实机验证

- 浏览器登录、本机登录、Bot 名单、头像。
- 多账号凭据分开加密保存在 `userData/accounts/<id>.enc`；旧单账号 `account.enc` 在首次成功连接后迁移。
- 悬浮输入框、Tab 宫格、全局快捷键。
- 旧版微信转发菜单验证过 2+ 接收 Bot、12 槽、ZIP/文本/媒体导入和收件状态。
- 多账号：添加/勾选/移除、账号分组侧栏、按账号投递（2026-11-12 代码完成，单测覆盖；未用两个真实账号做实机验收）。
- 保存到本地：设置开关、宿主构建/签名、默认/每次选择两条代码路径（**未在真实微信/Finder 上验证**）。
- 收件 → 发送 → 回复挂载；`unconfirmed` 持锁与 `resolve`。
- 原生伴侣：共享名单、原生输入框、草稿保护、Touch Bar 选择。
- `Cmd+W` 关闭主窗口后进程继续运行，Dock 图标隐藏；从托盘或深链重新打开主窗口时恢复。
- App/Dock 图标为黑煤球：1024px 画布、824px 内容安全区、四周 100px 透明边；状态栏图标不变。
- 快捷指令的 UI 入口暂时隐藏：Bot 详情的「快捷指令」来源 chip 和「复制快捷指令链接」行不显示；后端深链仍保留。
- DMG 签名 + 公证 + staple。

## 未验证 / 需人工

- 真实 Touch Bar 硬件的滑动惯性、重复点击。
- 麦克风/语音识别权限拒绝路径与识别质量。
- 每台机器、每个微信版本的菜单位置与缓存行为。
- 应用内更新：代码与单测完成；没有用两份真实签名版本跑过跨版本下载/替换/重启验收。0.1.5 及更早版本需要手动安装一次。
- App Intents（当前没有；用 URL 协议替代）。
- 系统登录项在真实重启后的行为（打包构建才写入）。

## 应用内更新

打包版（`app.isPackaged`）在 macOS 上通过 GitHub Release 的 `latest-mac.yml` 检查更新；arm64 和 x64 各取对应的 zip，下载完成后提示「重启并安装」。从 `/Volumes/` 直接运行的 App、开发模式和预览模式不检查。

Feed 只提供 zip，不提供 DMG；首次安装仍用 DMG。细节、状态机、缓存位置与未验证项见 [应用内更新](../subsystems/updates.md) 和 [数据位置](../reference/configuration.md)。

## 权限

| 权限 | 触发 |
| --- | --- |
| 辅助功能 / Apple Events | 读取 Finder 当前选区；首次会弹系统授权 |
| 麦克风 | 第一次开始语音输入 |
| 语音识别 | 第一次语音输入；优先设备端中文 |
| 通知 | 收到 Bot 回复 |
| 文件访问 | 用户主动选文件/拖放 |

## 数据位置

`~/Library/Application Support/Grok Bot Anywhere/`：`inbox/`、`ShareInbox/`、`cli/`、`composer-prefs.json`、`share menu state`。凭据在系统 Keychain + safeStorage。详见 [配置与数据位置](../reference/configuration.md)。

## 分享菜单

v6 只在应用私有目录生成已开启的分享项。旧宿主迁移、菜单缓存与验证范围见[分享菜单](../subsystems/share-menu.md#升级与缓存)。新布局的微信和 Finder 菜单仍待实机验收。

保存到本地只处理微信转发；macOS 分享扩展无法知道宿主 App，保存扩展用前台 App 的 bundle id 判断，且系统级注册可能让 Finder 也显示该行。当前未做严格的 Finder 隐藏。

## 验证

```sh
npm run test:desktop
cd native/macos && swift build && ./scripts/test.sh
npm run smoke && npm run smoke:native
```

## 相关

- [应用内更新](../subsystems/updates.md)
- [构建](../runbooks/build.md)
- [发布](../runbooks/release.md)
- [排障](../runbooks/troubleshooting.md)
