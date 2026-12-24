# 应用内更新（macOS）

状态：Current（代码与单测）；**macOS 双架构的跨版本实机更新未运行**。Windows / Linux 没有应用内更新。

## 范围

- 只对**打包后的 macOS 应用**生效，同时覆盖 `arm64` 与 `x64`。开发模式、`--preview`、从 DMG 直接运行都不检查。
- 0.1.5 及更早版本需要手动升级到 0.1.6。0.1.6 起可在应用内升级到后续版本。
- 更新源是 GitHub Releases 的 `latest-mac.yml`；应用只使用 HTTPS，不保存 token。

## 用户路径

1. 应用启动 15 秒后静默检查一次；设置 → 常规里也可以随时「检查更新」。
2. 有新版本时显示版本号和「下载更新」；下载中显示百分比进度条。
3. 下载完成后显示「重启并安装」。点击后 `electron-updater` 让 Squirrel.Mac 用本地缓存替换应用并重启。
4. 「更新说明」打开 GitHub 的最新 Release 页面。

不自动在退出时安装（`autoInstallOnAppQuit=false`）：用户明确点「重启并安装」才会替换。已经下载的文件留在更新缓存里，重新检查时会复用。

## Feed 与产物

| 项 | 值 |
| --- | --- |
| Feed | `https://github.com/RongleCat/grok-bot-anywhere/releases/latest/download/latest-mac.yml` |
| 线上更新包 | `Grok.Bot.Anywhere-<version>-arm64-mac.zip`、`Grok.Bot.Anywhere-<version>-mac.zip` |
| 配置 | 应用包内 `Contents/Resources/app-update.yml`（electron-builder 生成） |
| 缓存 | 见 [数据位置](../reference/configuration.md)；不在 `userData` 内 |

`latest-mac.yml` 同时列出两个 zip；`electron-updater` 按 `arm64` 文件名过滤，Rosetta 下优先 arm64，Intel 只取 x64。DMG 只用于首次安装，更新不使用 DMG。

GitHub Release 的 workflow 先分别构建两个架构，再由 `publish` job 下载两个 artifact，把 zip 文件名中的空格换成点，与 GitHub 资产名一致。运行 `desktop/scripts/generate-mac-update-info.mjs --require-both` 生成合并的 `latest-mac.yml`，先上传两个 DMG 和两个 zip，再上传清单。更新使用完整 zip，不请求未发布的 blockmap。

## 安全

- `latest-mac.yml` 和 zip 都通过 HTTPS 从 GitHub Release 获取；YAML 里的 `sha512` 由 `electron-updater` 校验。
- 下载完成后 Squirrel.Mac 校验新 App 的代码签名与当前 App 的 designated requirement 一致；签名不一致不会替换。
- zip 里的 App 已经 Developer ID 签名、公证并 staple；更新不绕过 Gatekeeper。
- 渲染层只拿到状态和版本号；下载、安装、退出都由主进程执行。

## 源码入口

| 文件 | 作用 |
| --- | --- |
| `desktop/src/main/updater.mjs` | electron-updater 生命周期、状态推送、下载/安装 |
| `desktop/src/shell/update-state.mjs` | 纯状态机与 `publicUpdate()` 契约 |
| `desktop/src/main/main.mjs` | 构造 updater、`update.*` IPC、`host.update` |
| `desktop/src/renderer/app.mjs` | 设置 → 常规的版本/检查/进度/重启 UI |
| `desktop/scripts/package-mac-signed.sh` | 生成签名+公证的 zip 和 `latest-mac.yml` |
| `desktop/scripts/generate-mac-update-info.mjs` | 合并两个架构的 feed，校验 zip 与 sha512 |
| `.github/workflows/macos-release.yml` | 双架构构建 + 合并 feed + 发布 Release |

## 状态契约

`host.update` 由 `publicUpdate()` 生成：

| 字段 | 含义 |
| --- | --- |
| `supported` / `reason` | 是否可更新；`PLATFORM`、`PREVIEW`、`UNPACKAGED`、`READ_ONLY_LOCATION`、`NO_UPDATE_CONFIG` |
| `status` | `idle`、`checking`、`up-to-date`、`available`、`downloading`、`downloaded`、`installing`、`error`、`unsupported` |
| `currentVersion` / `version` | 当前版本 / 可更新到的版本 |
| `progress` | `percent`、`transferred`、`total`、`bytesPerSecond` |
| `canCheck` / `canDownload` / `canInstall` | 渲染层按钮可用性；不靠 UI 自己推断 |
| `error` | `UPDATE_CHECK_FAILED`、`UPDATE_DOWNLOAD_FAILED`、`UPDATE_INSTALL_FAILED` 等稳定错误码 |

## 约束与已知边界

- 不把 DMG 挂载目录当成可更新位置：`/Volumes/` 下的 App 返回 `READ_ONLY_LOCATION`。
- 不把开发版指向真实 feed；`app.isPackaged` 为 false 时直接显示开发版提示。
- 读取 `app-update.yml` 失败时不猜测 URL，返回 `NO_UPDATE_CONFIG`。
- 应用被移动到没有写权限的位置时，下载仍可能成功，但 Squirrel 安装会报错；错误会回到设置页。
- GitHub 不可达、Release 尚未上传完 `latest-mac.yml` 时会显示检查失败；重试即可。
- 没有做增量下载；zip 每次都完整下载。

## 验证

```sh
cd desktop
npm test                         # update-state / update-info 用例
npm run build
node scripts/generate-mac-update-info.mjs --dir release --version <version> --require-both
```

本地打包需要签名环境，见 [打包与签名](packaging.md)。未运行：用两份真实签名版本做一次“旧版 → 新版”应用内更新；真实 GitHub Release 的 arm64/x64 各跑一次。

## 相关

- [桌面外壳](desktop-shell.md)
- [打包与签名](packaging.md)
- [macOS](../platforms/macos.md)
- [发布 runbook](../runbooks/release.md)
