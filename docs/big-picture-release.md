# Vnite Big Picture · Windows x64

大屏分支为 [feat/big-picture](https://github.com/logres/vnite/tree/feat/big-picture)，安装包见 [Releases](https://github.com/logres/vnite/releases)。保留上游作者、GPL-3.0 许可与音乐署名。公开包不内置上游私有服务凭据，官方登录、官方云同步和需要密钥的部分刮削源可能不可用。

## 首次迁移

退出 Vnite，确认使用普通模式。便携模式须先在原版切回普通模式并确认数据库可用。卸载旧的系统级程序，保留个人数据，然后安装本分支的用户级包。两个程序共享同一账户的游戏库和协议名，请勿同时运行。普通模式沿用原有用户数据目录。复查游戏条目、游玩时长、封面和快捷方式。

## Moonlight 一键进入大屏

在 Vibepollo 的「应用程序」中新建 Vnite，按实际安装位置替换下表里的 `<Vnite>`。用户级安装通常位于 `%LOCALAPPDATA%\Programs\vnite`。

| 选项 | 设置 |
| --- | --- |
| 命令 | 留空，避免串流服务接管游戏进程 |
| 独立命令 | `"<Vnite>\Vnite.exe" --stream-big-picture` |
| 命令准备工作 → 打开时执行命令 | 留空 |
| 命令准备工作 → 退出应用时要执行的命令 | `"<Vnite>\Vnite.exe" --end-stream-big-picture` |
| 图片 | `<Vnite>\resources\app.asar.unpacked\resources\moonlight.png` |
| 显示 | 使用虚拟显示器，选择「独占」，分辨率沿用设备配置 |
| 暂停时终止 | 开启，最后一台客户端断开时执行退出命令 |
| 提权运行、允许客户端命令 | 关闭 |

在主机端启用断开时恢复显示配置。Moonlight 刷新应用列表后，点 Vnite 即可。退出游戏会回到大屏。要结束串流，请在 Moonlight 断开或退出会话。串流中断不会强制结束游戏，请在游戏内另行保存。主机的显示布局由 Vibepollo 恢复。

重复启动会复用同一窗口。串流前已在大屏时，断开后保留大屏。原来在托盘、最小化或普通窗口时，会恢复对应状态。冷启动后断开会收回托盘，迟到的退出命令不会重新打开已关闭的 Vnite。

串流客户端使用原生触摸时，可以在大屏左右滑动切换游戏，上下滑动切换分组。右下角的小封面单击选中，双击或连续轻点两下直接启动。网格中的封面只负责选中游戏，回到大屏后也可以点「开始游戏」。第二根手指按下会取消当前手势，全部松开后可以重新操作。客户端若把触摸转换成鼠标点击，大屏会沿用鼠标操作。

从大屏启动时，控件淡出，游戏大图留在新窗口后面。退出游戏后自动回到所选封面。如果游戏仍在运行，切回 Vnite 后可以点大图或按返回键恢复控件。普通模式仍按原设置决定是否隐藏窗口。

## 合入上游

1. 保持 fork 的 main 跟踪 ximu3/vnite 的 main。同步前检查工作区和远端，更新 main 时只做快进。
2. 在 feat/big-picture 上合并审过的上游提交，保留用户级 NSIS 配置、独立更新源及大屏功能。package.json 的 version 继续跟随上游，供数据库迁移使用。
3. 在 Windows 上用 Node 24、项目指定的 pnpm 和 Rust MSVC 执行 pnpm install --frozen-lockfile、pnpm run build、node --test tests/*.test.mjs。实测手柄选游戏、启动、退出返回和音乐切换。

## 发布

1. 只递增 electron-builder.yml 中的 extraMetadata.version。格式为两位年份、月份、月内序号，例如 26.12.1 → 26.12.2 → 27.1.1。月份与序号不补零。
2. 先推送已验证的分支，再为相同提交推送对应标签，例如 git tag v26.12.2 和 git push origin v26.12.2。普通分支推送不会发布。
3. Windows release 工作流会校验分支、构建测试、核对更新清单和 SHA-512，并创建草稿。检查草稿中的安装程序、blockmap 和 latest.yml，先实测安装、升级和回读数据。不要将本机数据库、私有配置或游戏素材打进发布包。
4. 补充发布说明，确认后将草稿发布为最新稳定版。客户端启动时检查 logres/vnite 的 Releases，用户选择下载和安装。若发生回归，用更高版本号发布修复包，避免让新版数据库直接回退到不兼容的旧程序。
