# 子系统索引

状态：Current。每个页面对应一个可独立修改、可独立验证的行为边界。

| 子系统 | 负责什么 | 页面 |
| --- | --- | --- |
| 桌面外壳 | 窗口生命周期、托盘、全局快捷键、深链、单实例、登录项、Windows Explorer 转发、CLI 安装 | [desktop-shell](desktop-shell.md) |
| 渲染层 | 主窗口四个页面、悬浮输入框、Tab 宫格、主题、头像展示 | [renderer-ui](renderer-ui.md) |
| 投递服务 | 账号会话、SQLite 收件库、上传、发送状态机、回复挂载、分享收件箱 drain | [delivery-service](delivery-service.md) |
| 分享菜单 | macOS 12 槽微信分享、宿主 App、注册与更新；Windows 差异 | [share-menu](share-menu.md) |
| 原生伴侣 | Swift 进程、NDJSON、Touch Bar、原生输入框、语音、草稿保护 | [native-companion](native-companion.md) |
| 协议 SDK | 非官方 Node SDK / CLI、登录、名单、SSE、附件 | [client-protocol](client-protocol.md) |
| 头像 | 两条渲染路径、ID 派生、菜单静态图标 | [avatar](avatar.md) |
| 应用内更新 | macOS 双架构检查/下载/重启安装、GitHub feed、Squirrel 签名校验 | [updates](updates.md) |
| 打包 | electron-builder、双架构 DMG、签名公证、Windows zip | [packaging](packaging.md) |

## 改动前

1. 找到拥有该行为的页面，读“约束”和“验证”。
2. 顺着源码链接确认实现，不要只看本文。
3. 改完同步更新本页表格里对应页面的“当前行为”；如果新增子系统，在 `docs/catalog.json` 加条目。

## 页面模板

新页至少包含：状态、职责与边界、源码入口、运行时路径、状态/数据、约束、验证命令、未验证项。

## 维护一份 reference

改变一个已文档化的职责、接口、状态迁移、运行时路径、兼容规则或失败行为时，在同一个改动里更新拥有该事实的页面。纯内部重构、不改变这些契约的，不需要改文字。

- 每个事实只放在一个页面；其他页面链接过去。
- 链接源码文件与命名符号，不复制会快速过期的实现细节。
- 说明字段含义与约束，而不只是签名。
- 新页面至少写：职责与边界、真源、主运行时路径、状态迁移、约束、验证命令、失败/兼容行为。
- 当前行为与提案分开；提案放 issue 或 `projects/`，不要混进 Current 页面。

## 描述一个改动的语义变化

对受影响的每个子系统，说明：触发条件、改前行为、改后行为、接口/状态/兼容性/失败行为的变化。链接对应 reference、实现和验证证据。纯重构要明确说“契约不变”。

这是作者给审查者的说明，审查者仍需对照 diff 与代码验证；文档更新本身不证明实现。

## 审查一个改动

1. 找到受影响的子系统和真实运行时路径。
2. 对照 base/head 代码，追踪调用方与状态迁移，不只看出改动的行。
3. 检查契约变化是否写进拥有者页面，源码链接是否有效。
4. 检查引用的测试/运行证据是否真的覆盖了声称的行为；没跑的检查要列出来。
