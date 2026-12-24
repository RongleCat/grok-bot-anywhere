# 发布

状态：Current。macOS DMG 已能签名+公证，并同时产出应用内更新用的 zip 与 `latest-mac.yml`；Windows 只有未签名 zip。

## 发布前检查单

- [ ] `git status` 干净；要知道发布的是哪个 commit。
- [ ] `npm run test:all` 通过（记录数字）。
- [ ] `cd native/macos && swift build` 通过。
- [ ] `npm run build` 成功；`out/` 与源码一致。
- [ ] 版本号在 `desktop/package.json` 里已更新（当前 0.1.6）。
- [ ] 0.1.6 的修复清单见 [更新说明](../updates/0.1.6.md)。
- [ ] 签名环境 `~/.gba-signing/env` 存在且未过期。
- [ ] 产物时间晚于最后一次源码/配置修改；否则重打。
- [ ] 在干净用户目录安装并启动一次（至少 macOS）。
- [ ] 发布后检查 `latest-mac.yml` 同时列出 arm64 与 x64 zip，且 `releases/latest/download/latest-mac.yml` 可访问。

## GitHub Actions（macOS）

`.github/workflows/macos-release.yml` 支持手动触发和 `v*` tag。两个架构都在 `macos-15` 上运行，先选 Xcode 16，再构建 Swift companion 和两个分享扩展模板，最后签名、公证和 staple：

- arm64：原生构建
- x64：同一 runner 上以 `GBA_TARGET_ARCH=x86_64` 交叉构建 native helper

仓库需要这些 Actions secrets（已在本机配置）：

| Secret | 内容 |
| --- | --- |
| `MAC_CERTIFICATE_P12` | Developer ID Application 证书 `.p12` 的 base64 |
| `MAC_CERTIFICATE_PASSWORD` | p12 密码 |
| `MAC_CERTIFICATE_NAME` | 完整 identity，如 `Developer ID Application: ...` |
| `APPLE_API_KEY_P8` | App Store Connect API `.p8` 文件内容 |
| `APPLE_API_KEY_ID` | Key ID |
| `APPLE_API_ISSUER` | Issuer ID |
| `APPLE_TEAM_ID` | Team ID |

手动运行：

```sh
gh workflow run macos-release.yml -f version=0.1.6
```

CI 会验证 App 的签名、架构、App ticket、DMG ticket、zip 完整性和 `app-update.yml`，并上传 `macos-arm64` / `macos-x64` artifact（DMG、更新 zip、单架构 `latest-mac.yml`）。

Tag 构建在矩阵完成后运行 `publish` job：下载两个 artifact，用 `desktop/scripts/generate-mac-update-info.mjs --require-both` 合并出同时包含 arm64/x64 的 `latest-mac.yml`，再把 DMG、zip、feed 一起挂到 Release。

**Tag 构建会自动发布 Release**：push `v*` tag 时，macOS 与 Windows workflow 都会用 `gh release create/upload` 把资产挂到同名 Release；手动 `workflow_dispatch` 只上传 Actions artifact，不创建 Release。Release notes 来自 `docs/updates/<tag去掉v>.md`，缺失会直接失败。

手动 dispatch 的 artifact 里每个架构各有一份单架构 `latest-mac.yml`。如果要从手动构建发布，先下载 `macos-arm64` 与 `macos-x64`，把文件放进同一个目录，再运行 `node desktop/scripts/generate-mac-update-info.mjs --dir <目录> --version <版本> --require-both`。

## macOS

```sh
cd desktop
GBA_TARGET_ARCH=arm64 npm run build:native
GBA_TARGET_ARCH=arm64 npm run build:share
npm run package:mac-arm
GBA_TARGET_ARCH=x86_64 npm run build:native
GBA_TARGET_ARCH=x86_64 npm run build:share
npm run package:mac-intel
```

`package:mac-all` 只连续调用两个打包脚本，不会重建 native helper；双架构必须像上面这样分别用 `GBA_TARGET_ARCH` 重建，否则两种 DMG 会带同一个架构的伴侣。

产物：

```text
release/Grok Bot Anywhere-0.1.6-arm64.dmg
release/Grok Bot Anywhere-0.1.6.dmg            # x64
release/Grok Bot Anywhere-0.1.6-arm64-mac.zip  # arm64 应用内更新
release/Grok Bot Anywhere-0.1.6-mac.zip        # x64 应用内更新
release/latest-mac.yml                          # 单架构本地产物；CI 发布前合并
```

校验：

```sh
codesign --verify --deep --strict "release/mac-arm64/Grok Bot Anywhere.app"
codesign -dv --verbose=2 "release/mac-arm64/Grok Bot Anywhere.app"
spctl -a -vvv -t install "release/mac-arm64/Grok Bot Anywhere.app"
xcrun stapler validate "release/Grok Bot Anywhere-0.1.6-arm64.dmg"
unzip -t "release/Grok Bot Anywhere-0.1.6-arm64-mac.zip"
cat release/latest-mac.yml
```

`codesign -dv` 应显示 Developer ID、`flags=0x10000(runtime)`、`Notarization Ticket=stapled`。

## Windows

两条路，商店优先。

**Store**：`.github/workflows/windows-store.yml` 读仓库变量 `STORE_PACKAGE_NAME`、`STORE_PUBLISHER`、`STORE_PUBLISHER_DISPLAY_NAME`，产出未签名完整 MSIX，上传 Partner Center；商店认证后重签。账号免费、不需要证书。完整步骤与认证说明见 [Store 提交](store-submission.md)。

**侧载**：`.github/workflows/windows-release.yml` 会构建 app zip、完整 MSIX、share helper zip 和稀疏 share MSIX，并上传 `unsigned-for-signing`。配置 SignPath 变量后会提交签名；未配置时只产出未签名 artifact。

签名前必须确认：

- `WINDOWS_PUBLISHER` 与签名证书 Subject 完全一致。
- SignPath artifact configuration 覆盖 app zip、完整 MSIX、share zip 和稀疏 MSIX。
- 完整 MSIX 的 share target 和安装器仍需 Windows 实机验证。

本地侧载打包：

```powershell
cd desktop
npm run package:win
```

Windows 构建会在 GitHub 托管的 Windows runner 中解压 `release/Grok Bot Anywhere-0.1.6-win.zip`，以 `--smoke-test` 启动可执行文件并检查退出码。这一步不覆盖 Windows 真机安装与系统集成。便携版未签名，SmartScreen/SAC 可能拦截。

## 0.1.6 发布记录

[GitHub Release](https://github.com/RongleCat/grok-bot-anywhere/releases/tag/v0.1.6) 于 2026-12-24 发布。标签 `v0.1.6` 指向 `38c2ef8`。安装与升级步骤见[更新说明](../updates/0.1.6.md)。

- [macOS 构建](https://github.com/RongleCat/grok-bot-anywhere/actions/runs/51535342526) 完成 arm64 和 x64 的 Developer ID 签名、公证与票据验证。Intel 构建首次未分配到运行器，单独重试通过。已从正式 arm64 更新包解压启动并通过隔离冒烟测试。核对了两种架构的下载地址、文件尺寸、SHA-512 与合并更新清单。
- [Windows 构建](https://github.com/RongleCat/grok-bot-anywhere/actions/runs/51535342563) 在 Windows runner 解压未签名的 x64 便携版并通过 `--smoke-test`。另行构建的 [Store MSIX](https://github.com/RongleCat/grok-bot-anywhere/actions/runs/51535501204) 为 `0.1.7.0`，包内应用为 `0.1.6`，未提交商店。
- 本地执行 `npm test` 通过 desktop 228、client-protocol 61、avatar 1 项。Swift 11 项通过，使用 macOS 26.5 SDK 并显式传入 Swift Testing 插件路径。原生构建、分享扩展构建、Electron、渲染和原生冒烟测试以及文档校验通过。
- 未运行 Windows 实机安装、Linux、微信转发、Touch Bar 硬件、真实账号发送和应用内跨版本升级。

| 线上文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `Grok.Bot.Anywhere-0.1.6-win.zip` | 154271676 | `7667628b3f6012f2567a90318f4e914967373856022a253cce3c7b5408d99f5e` |
| `Grok.Bot.Anywhere-0.1.6-arm64.dmg` | 124364650 | `2afcc6958759803829352cef6974ddec3f11f600e6cb798e8ca648e802a9a886` |
| `Grok.Bot.Anywhere-0.1.6.dmg` | 130413732 | `619def5f2c91da23853176a995233aa185270a120839c95801f1d8e6ffa6bc8e` |
| `Grok.Bot.Anywhere-0.1.6-arm64-mac.zip` | 120211872 | `39eeda977d5cace59e254077874829265d5be8fd0b24ce311adf2d74ee3eb67f` |
| `Grok.Bot.Anywhere-0.1.6-mac.zip` | 126236452 | `040a8c991d52a4c8d3be2d1174417f586417d4658aaa020ec367f804ccc994b9` |
| `latest-mac.yml` | 541 | `616f322da12237e0daf646de422913bd8dca3139c4fa3f5cec49c957918485b1` |

## 0.1.5 发布记录

```text
Commit: 7c0fbe6 (tag v0.1.5)
macOS: arm64 DMG 125,399,008 bytes (~119.6 MiB); x64 DMG 131,972,190 bytes (~125.9 MiB); Developer ID signed, notarized, stapled
GitHub Actions: macOS release 43434824232 success (both arches); Windows release 43434824254 success
Windows: x64 zip 153,789,560 bytes (~146.7 MiB); unsigned; Windows install/self-sign not run
SHA256: arm64 75ef9aab4da1a9b849a251b3c5a9f354bc1c5a3350046611a4823e4cd0a3fc65
SHA256: x64 2a8a3cf91dd319b2af50b61add7b471b07ab774e07165fb3bae2a1ab62301cc2
SHA256: win 9d121459e216ecadf49af06ee42d665b8f37f6cee186385718d35e6f9fc38488
GitHub Release: https://github.com/RongleCat/grok-bot-anywhere/releases/tag/v0.1.5
Tests: desktop 191 passed; client-protocol 61 passed; docs check passed; smoke passed
Not run: Swift test suite (CommandLineTools lacks SwiftUIMacros), avatar test (vendor/bloub submodule not initialized), Windows real-device install, live WeChat/Finder save flow, real two-account send/share
```

0.1.5 的更新说明见 [0.1.5 更新说明](../updates/0.1.5.md)。

## 0.1.4 发布记录

```text
Commit: 0997cd6 (tag v0.1.4)
macOS: arm64 DMG 118.6 MiB; x64 DMG 124.6 MiB; Developer ID signed, notarized, stapled
GitHub Actions: macOS release 42161064225 passed both arm64 and x64; Windows release 42161064284 passed
Windows: x64 zip 146.7 MiB; unsigned; CI build succeeded; Windows install/self-sign not run
SHA256: arm64 3774a87d24d6f4c1d12b44403e85ebb855237d6701b5314ca197cd2f35ab635b
SHA256: x64 f7417f39743133f705de2f7f39a2208be50e6b6389bbae644018d935e7e1ef8b
SHA256: win 765066c0eb6c8eacaca32da5683b29670236c9c253c47ac84949301ae26bd687
GitHub Release: https://github.com/RongleCat/grok-bot-anywhere/releases/tag/v0.1.4; assets arm64 DMG, x64 DMG, Windows zip
Feishu: tutorial updated with 0.1.4 download links for arm64, x64 and Windows; update note https://jcng5q8n0f3z.feishu.cn/wiki/LkMKwmJKKi2narkJNFycVjuunEf; all links anyone_readable
Tests: desktop 170 passed; client-protocol 61 passed; avatar 1 passed; docs check passed
Not run: Windows real-device install, Touch Bar hardware, live WeChat send on this exact build
```

0.1.4 的用户操作文档：[Grok Bot Anywhere 下载与使用教程](https://jcng5q8n0f3z.feishu.cn/wiki/HwHmwM4dcidx8Wko50QcJlgGnyd)；更新说明见 [0.1.4 更新说明](../updates/0.1.4.md)。

## 0.1.3 发布记录

```text
Commit: 38dd40d
macOS: arm64 DMG 118.6 MiB, x64 DMG 124.6 MiB; Developer ID signed, notarized, stapled
Checks: codesign --verify --deep --strict, spctl, stapler validate, hdiutil verify passed for both; packaged arm64 and x64 smoke passed
Windows: x64 zip 146.7 MiB; unsigned; extracted and app.asar version 0.1.3 verified on macOS; Windows install/self-sign not run
SHA256: arm64 2f3fe166d7225e79e735f5b91b04dac127ae0944fe45a1b016b7ae23eac5090b
SHA256: x64 e8110edebed0af3a4b8b1d267a31056d61ab4829e81df0d8612422f23cae2196
SHA256: win b5b8fc73f005cb01d8db250bf6f4a674d8066e944e935c572f0d4a1461f5bf02
Tests: desktop 167 passed; client-protocol 61 passed; avatar 1 passed; Swift 8 passed; docs check passed
Not run: Windows real-device install, Touch Bar hardware, live WeChat send on this exact build
```

0.1.3 的用户操作文档：[Grok Bot Anywhere 下载与使用教程](https://jcng5q8n0f3z.feishu.cn/wiki/HwHmwM4dcidx8Wko50QcJlgGnyd)；更新说明见 [0.1.3 更新说明](../updates/0.1.3.md)。

## 0.1.2 发布记录

```text
Commit: 95661dd
macOS: arm64 DMG 120 MB, x64 DMG 125 MB; Developer ID signed, notarized, stapled
Checks: codesign --verify --deep --strict passed for both; spctl accepted; stapler validate passed
Tests: desktop 161 passed; client-protocol 60 passed; avatar 1 passed; Swift 8 passed; docs check passed; packaged arm64 smoke passed
Feishu: tutorial updated with 0.1.2 download links and update note; both files set to tenant-readable links
Not run: Windows real-device install, Touch Bar hardware, live WeChat send on this exact build
```

0.1.2 的用户操作文档：[Grok Bot Anywhere 下载与使用教程](https://jcng5q8n0f3z.feishu.cn/wiki/HwHmwM4dcidx8Wko50QcJlgGnyd)；更新说明见 [0.1.2 更新说明](../updates/0.1.2.md)。

在 release note / 交接里写：

```text
Commit: <sha>
macOS: arm64 DMG <size>, x64 DMG <size>; arm64/x64 update zip <size>; codesign + notarized + stapled
Windows: zip <size>; unsigned; smoke not run
Tests: desktop 129 passed; swift build ok
Not run: Windows install, Touch Bar hardware, real WeChat forward on this build
```

## 不要做

- 不要把 `release/`、DMG、zip 提交进 git（已 ignore）。
- 不要把 `~/.gba-signing/env`、API key、证书密码写进仓库或聊天。
- 不要在产物早于源码时对外发布；先重打。
- 不要把“未签名 zip”描述成可分发安装包。
- 不要只上传一个架构的 `latest-mac.yml`；发布前必须用合并脚本生成双架构 feed。
- 0.1.5 及更早版本没有应用内更新代码；第一个带更新能力的版本仍需用户手动安装。

## 相关

- [打包与签名](../subsystems/packaging.md)
- [构建](build.md)
- [LESSONS](../../LESSONS.md)
