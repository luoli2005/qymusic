# 拾频

拾频是一款本地优先的桌面音乐播放器。你可以把网易云音乐、QQ 音乐和本机录音放进同一张歌单，在同一个窗口看歌词、切歌和调整外观。仓库名为 qymusic，当前优先开发和验证 Apple Silicon Mac。

[下载拾频桌面版](https://github.com/luoli2005/qymusic/releases/latest) · [版本说明](docs/版本说明.md) · [Folia 与 Mineradio 的取舍](docs/桌面播放器设计方案.md)

![拾频的暖纸主题，演示曲《夜航》的歌词按当前播放时间高亮](docs/images/lyrics.jpg)

## 开始听歌

1. 在左栏选择「网易云音乐」或「QQ 音乐」，点「登录并同步歌单」，在平台的官方窗口完成登录。回到拾频后即可查看已同步的喜欢、自建和收藏歌单。同步页显示平台总数与实际读取的数量。
2. 在曲库、账号歌单或搜索结果点「多选」。可以一边搜索歌名或艺人、一边切换来源，勾好的曲目会保留。点「加入歌单」可选择已有歌单或新建混合歌单。也可以从「添加音乐」粘贴分享链接或导入本机音频文件。
3. 点歌名播放。底栏显示实际播放来源和本次音频可确认的编码、码率。平台只提供试听时，界面会显示试听状态；无法取得音源时也会保留歌单条目。
4. 点底栏封面进入歌词页。网易云提供逐字时间或导入逐词 LRC 时，当前唱到的词会高亮。滚动歌词可自由查阅，点「回到当前句」恢复跟随，点某句可跳到那里。可打开译文，或在「歌词校准」按 0.1 秒提前或延后本曲歌词。
5. 在「外观设置」→「强调色」选「跟随封面」，切歌时封面颜色会用于界面和歌词舞台。也可以选固定颜色。深浅色、字号、间距、动效与歌词布局可单独调整，支持导入和导出主题 JSON。影院布局可全屏显示当前句与下一句。
6. 播放时可从系统媒体面板查看当前曲名，使用系统支持的播放、暂停和切歌控制。首次打开也可以点「播放选集」，直接播放随应用附带的四首器乐。

若平台歌曲播放失败，点「管理账号」进入该平台。需要续登时在官方窗口确认，回来点「重试这首」，播放器会沿用原录音、队列和可恢复的进度。也可以手动跳到下一首。

## 播放与音质

| 内容 | 如何验证 |
| --- | --- |
| 网易云音乐 | 拾频使用当前登录会话请求所选录音，拿到音源后在应用内播放。Apple Silicon 实测覆盖 MP3 320 kbps、FLAC 和曲终自动切歌。能否取得整曲及其音质取决于曲目和账号。 |
| QQ 音乐 | 在底栏点「QQ 音质」，可选自动、优先 320 kbps 或优先无损。设置在下次开始播放 QQ 曲目时生效。0.3.2 已在 Mac 上用同一首会员录音验证 MP3 320 kbps 和 FLAC 应用内播放。 |
| 本机文件 | 集成播放器读取所选文件。支持 MP3、FLAC、M4A、AAC、WAV、OGG、Opus 和 WebM，实际可解码格式取决于当前桌面运行时。 |
| 双来源队列 | 曲终、来源和试听状态可在「播放记录」中检查。已在 Apple Silicon Mac 用登录账号的歌单验证双向自然切歌，公开验证进展见 [Mac 播放验收 issue](https://github.com/luoli2005/qymusic/issues/1)。 |

Apple Silicon Mac 的一次登录账号实测中，点击一次播放后，三首原平台录音依次从头自然播完。全程无手动拖动或切换音源。

| 顺序 | 原平台 | 录音时长 | 此次取得的音源 |
| --- | --- | ---: | --- |
| 1 | 网易云音乐 | 35.805 秒 | FLAC，约 987 kbps |
| 2 | QQ 音乐 | 98.149 秒 | 平台标记需付费播放的会员录音；AAC，标称 96 kbps 档，实测平均约 98 kbps |
| 3 | 网易云音乐 | 37.709 秒 | FLAC，约 511 kbps |

这些数值对应这一次的三首录音。平台实际授权、设备和录音版本都会影响可取得的音质。Windows 账号整曲播放、双向切歌和音质仍待实机验证。

**QQ 首选音质如何生效？** 选择无损后，拾频按该录音在 QQ 曲库列出的 FLAC、320 kbps MP3、平台默认音源依次申请。选择 320 时从 MP3 档开始。若 QQ 对整次直连请求返回错误，拾频转由应用内的 QQ 官方播放器取流。这个播放器自行选择音质。

「QQ 音质」同时显示本次首选和实际音质。编码、完整媒体的字节数、曲库档位和播放时长可用来核对返回的版本。「AAC · 96 kbps 档 · 平均约 98 kbps」表示曲库把该文件列入 AAC 96 档，平均值按此次取得的文件大小和时长计算。证据不足时会显示档位待核实。

在 Apple Silicon Mac 上，0.3.1 对两首会员录音的自动、320、无损直连请求均收到 QQ 业务码 405。随后应用内的 QQ 官方播放器选择了 AAC 96 档。

**0.3.2 的同曲对照。** Mineradio 2.2.0 的 Electron 源码版通过自己的 QQ 登录窗口获得会员会话，从该账号「我的喜欢」播放上述第一首录音。拾频按其普通 QQ 网页播放请求独立适配了会员会话，在本应用自己的 QQ 分区取得播放授权。对于官方响应里使用 HTTP 的 CDN 基础地址，拾频对同一受信主机和同一授权路径使用 HTTPS。媒体只在本机通过临时播放地址交给拾频的音频元素。

| 本次首选 | Mineradio 实际使用的 QQ 音频 | 拾频 0.3.2 Mac 实际使用的 QQ 音频 |
| --- | --- | --- |
| 320 kbps | 3,929,032 字节，与该曲 MP3 320 档匹配 | 3,929,032 字节，MP3，320 kbps |
| 无损 | 13,127,781 字节，与该曲 FLAC 匹配 | 13,127,781 字节，FLAC，约 1,069 kbps |

两款应用均观察到播放进度前进，音频元素报告的录音时长均约 98.149 秒。拾频的 FLAC 在 Mac 上从头自然播完。测试中也曾回落至 AAC 96，实际结果以当次返回的音源为准。Mineradio 源码在 Mac 测试时仅调整了 Windows 专用的 Direct3D 图形设置。[上游 QQ 播放实现](https://github.com/XxHuberrr/Mineradio-paused/blob/649c787d22fd283b5431899eca3ee6a509319247/server.js#L3622-L3704)

**0.4.0 的会员歌单复验（2026-12-06）。** 在 Apple Silicon Mac 上重新登录 QQ 后，使用已安装的拾频，把上述三首账号歌单录音按原顺序播放一次，QQ 首选设为无损。三首都触发了播放器的自然曲终事件，事件位置等于录音时长。两个交接点均自动切歌，播放记录中三首均为「原平台完整播放」。

| 顺序 | 原平台 | 实播时长 | 实播编码与平均码率 | 完整媒体大小 |
| --- | --- | ---: | --- | ---: |
| 1 | 网易云音乐 | 35.805 秒 | FLAC，约 987 kbps | 4,417,778 字节 |
| 2 | QQ 音乐 | 98.149 秒 | FLAC，约 1,069 kbps | 13,127,781 字节 |
| 3 | 网易云音乐 | 37.709 秒 | FLAC，约 511 kbps | 2,407,604 字节 |

在同一安装版本中另选「优先 320 kbps」，从歌单重新播放中间的 QQ 录音，实际收到 3,929,032 字节的 MP3。应用内音频元素报告时长 98.149 秒，观察时已播放到 5.29 秒。该文件与 QQ 曲库列出的 320 档字节数一致。

在同一台 Mac 的 Folia 0.8.2 中，使用同一 QQ 会员账号从「我喜欢」播放同一录音。默认音质选「极高」时，播放器进度前进，实际媒体为 44.1 kHz 的 MPEG-1 Layer III，音频帧码率为 320 kbps。切换至「无损」后，从歌单重新起播，进度从 2 秒走到 5 秒。新媒体的 FLAC STREAMINFO 显示双声道、16 bit、48 kHz、4,711,154 个采样点，对应 98.149 秒。Folia 的无损档验证覆盖了实际解码播放及录音时长，此次完整播至曲终的无损测试由拾频完成。

曲库、歌单及本地文件选择保存在本机 SQLite。平台登录会话由 Electron 在各自独立的持久化会话中管理。分享链接、歌曲和歌单使用稳定的来源标识，临时音频地址只供当次播放。平台曲目、歌词和专辑封面按需从相应平台读取。

## 技术栈与开发

项目采用单包结构，依赖和命令统一在根目录的 package.json 管理，版本固定在唯一的 pnpm-lock.yaml。主进程在 `src/main/`，窗口桥接在 `src/preload/`，React 界面在 `src/renderer/`，跨进程共享类型在 `src/shared/`。macOS 和 Windows 共用 Electron Forge 打包流程。

Electron 承载桌面窗口、平台会话、媒体读取和本机 SQLite；React、TypeScript 与 Vite 构建界面。播放器维护统一的队列和时间轴，平台适配器负责目录、音源、歌词和封面。客户端按可取得的音源使用 HTML 音频或 QQ 官方播放引擎，界面通过受限的 Electron 桥接调用桌面能力。

开发推荐使用 Node.js 24，以及根目录 package.json 指定版本的 pnpm。在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm start
```

`pnpm start` 构建界面并启动桌面客户端。`pnpm dev` 用于浏览器中的界面开发。在 macOS 上生成 Apple Silicon 安装包。

```sh
pnpm package:mac
```

构建产物位于 `out/`。构建器验证新版本后，清理同架构、已确认属于本项目的旧应用和安装包。Mac 安装包使用本地签名，尚未经过 Apple 公证。Windows 构建入口是 `pnpm package:win`。两端 CI 都会实际启动打包后的桌面窗口并播放随附音乐。Windows 个人会员账号的在线实播仍待实机核验。

维护者将通过验收的提交推到与包版本一致的发布分支（例如 `release/v0.4.0`）后，两端构建、测试和成品播放检查全部通过才会发布 GitHub Release，附 DMG、EXE 和 SHA-256 校验文件。

## 参考项目

拾频在产品设计与交互思路上参考了 [Folia](https://github.com/chthollyphile/folia-major) 和 [Mineradio](https://github.com/XxHuberrr/Mineradio-paused)。拾频的曲库、队列、同步适配器、桌面桥接和歌词界面在本仓库独立实现。

- **Folia** 按来源组织播放能力，并通过不同排版与动效组织全屏歌词。拾频借鉴了按来源读取歌单、区分整曲与试听，以及将歌词布局作为外观设置的思路。Folia 的 QQ 高品质从 320 降至 128，无损从 FLAC 降至 320、128。[QQ 档位](https://github.com/chthollyphile/folia-major/blob/a82d000d077e4731427bff895db5dc6b3c3c8c7b/sources/qq/core/qqProvider.ts#L58-L84) · [QQ 歌单分页](https://github.com/chthollyphile/folia-major/blob/a82d000d077e4731427bff895db5dc6b3c3c8c7b/sources/qq/core/qqProvider.ts#L810-L833) · [歌词主题预览](https://github.com/chthollyphile/folia-major/blob/a82d000d077e4731427bff895db5dc6b3c3c8c7b/README.md#L69-L122) · [AGPL-3.0](https://github.com/chthollyphile/folia-major/blob/a82d000d077e4731427bff895db5dc6b3c3c8c7b/LICENSE)
- **Mineradio** 将歌词、封面和随音乐变化的画面组合为沉浸播放视图。拾频借鉴了独立歌词舞台、可调布局和本地自定义歌词的交互。Mineradio 从所选音质向下尝试，并分别记录所选档位与可用音源。[QQ 档位](https://github.com/XxHuberrr/Mineradio-paused/blob/649c787d22fd283b5431899eca3ee6a509319247/server.js#L1228-L1249) · [播放结果](https://github.com/XxHuberrr/Mineradio-paused/blob/649c787d22fd283b5431899eca3ee6a509319247/server.js#L3663-L3704) · [歌词舞台与视觉控制](https://github.com/XxHuberrr/Mineradio-paused/blob/649c787d22fd283b5431899eca3ee6a509319247/README.md#L96-L104) · [GPL-3.0](https://github.com/XxHuberrr/Mineradio-paused/blob/649c787d22fd283b5431899eca3ee6a509319247/LICENSE)

仓库内演示器乐由项目合成，演示封面由项目生成，美术图标由项目绘制。参考项目的源码与素材遵循各自仓库所列许可。
