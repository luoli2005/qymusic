# 拾频

拾频是一款本地优先的桌面音乐播放器。你可以把网易云音乐、QQ 音乐和本机文件加入同一张歌单，在同一窗口播放、看同步歌词和调整外观。

**开发中的 Mac 版本**通过 `feat/mac-player` 分支提交评审。代码、平台播放能力与实测结果会随对应 PR 更新。[实现分支](https://github.com/luoli2005/qymusic/tree/feat/mac-player) · [查看实现 PR](https://github.com/luoli2005/qymusic/pulls?q=is%3Apr+head%3Afeat%2Fmac-player) · [验收 issue](https://github.com/luoli2005/qymusic/issues/1)

## 设计

项目采用 Electron、React、TypeScript、Vite 和 SQLite。一个根 package.json 管理界面、队列、平台适配器以及桌面打包。主进程、预加载桥接、渲染界面和共享类型分别放在 `src/main`、`src/preload`、`src/renderer`、`src/shared`。macOS 与 Windows 共用 Electron Forge，首版优先在 Apple Silicon Mac 上验证。

登录会话和个人曲库保存在本机。曲目是否可以整曲播放以及能取得哪一档音质，由平台、录音和账号决定。应用分别记录试听、可验证的整曲、音源和音质。

## Mac 实播记录

在 Apple Silicon Mac 的一次会员账号测试中，点击一次播放后，队列先播放网易云 FLAC（35.805 秒，约 987 kbps），自动接上 QQ 音乐的付费原录音（98.149 秒，AAC 96 kbps 档，实测平均约 98 kbps），再接上网易云 FLAC（37.709 秒，约 511 kbps）。三首都自然播完，全程无拖动和换源。本次结果只覆盖测试的录音、账号与设备，Windows 实机仍待验证。[验收记录](https://github.com/luoli2005/qymusic/issues/1)

## 本地开发

实现落入开发分支后，使用 Node.js 24 和根目录 package.json 指定版本的 pnpm 运行：

```sh
git clone --branch feat/mac-player https://github.com/luoli2005/qymusic.git
cd qymusic
pnpm install --frozen-lockfile
pnpm test
pnpm start
```

## 参考项目

拾频从 Folia 的多来源歌单与全屏歌词主题、Mineradio 的独立歌词舞台和视觉布局获得设计启发。曲库、队列、同步适配器、桌面桥接和界面由本项目独立实现。[Folia](https://github.com/chthollyphile/folia-major) · [Mineradio](https://github.com/XxHuberrr/Mineradio-paused)
