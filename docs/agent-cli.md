# Vnite CLI · Windows

`vnite-cli.exe` 随本分支的 Windows 安装包提供，位于 `Vnite.exe` 旁。先打开同一 Windows 用户的 Vnite，等游戏库加载完成。最小化到托盘也能用。命令通过本机命名管道访问正在运行的游戏库，不启动 Vnite，不要求打开界面，不单独运行服务。

## 先查询，再执行

以下 PowerShell 7 示例都只读。自定义安装时替换路径。`help` 在 Vnite 退出后也能用。

```powershell
$v = Join-Path $env:LOCALAPPDATA 'Programs\vnite\vnite-cli.exe'
& $v help
& $v status
& $v scan
& $v games --query '9nine'
$missing = & $v games --missing-bgm | ConvertFrom-Json
if (-not $missing.ok) { throw $missing.error.message }
$missing.data.games | Select-Object id, name, directory, bgm
& $v bgm fill
```

每次调用向标准输出写一条 UTF-8 JSON。成功时读取 `version`、`ok` 和 `data`。失败时读取 `error.code`、`error.message` 以及可能存在的 `data`。当前协议版本为 `1`。`--json` 可以省略。扫描和配乐操作默认预览，也可显式传 `--dry-run`，与 `--apply` 互斥。

**沙箱中的 Agent** 如果托盘里的 Vnite 明明在运行，命令却找不到程序或返回 `NOT_RUNNING`，先检查当前进程的 `LOCALAPPDATA` 是否指向隔离目录。按宿主的权限流程，在同一 Windows 用户的正常会话里运行 `vnite-cli.exe status`。无需重新启动 Vnite、复制会话文件或直接访问数据库。

### 扫描

1. 从 `status` 的 `data.scanners` 取得配置的扫描器 ID、路径和数据源。`data.scan` 给出当前或最近一次扫描进度。
2. `scan [--scanner ID]` 根据现有目录层级和忽略规则列出已识别数量 `known`、待识别目录 `pending`。预览不调用刮削源，不写游戏库。省略 ID 时扫描全部已配置目录。
3. 确认范围后运行 `scan --scanner ID --apply`。这会重新读取目录，走和界面相同的入库流程，可能访问已配置的刮削源。等待结束后检查 `scannedGames`、`gamesAdded` 和 `failedFolders`。待识别目录数不等于最终新增数。

### 补配乐

- `games` 包含历史记录。`games --missing-bgm` 只列本机能找到游戏路径、同时缺少绑定（`missing`）或本地绑定失效（`broken`）的游戏。`present` 表示本地文件存在且非空。`remote` 表示已有 HTTPS 绑定，不访问或返回该 URL。
- 用 `games --query TEXT` 搜索名称、原名、厂商等。核对 `name`、`originalName`、`vndbId` 和 `directory`，写入时使用游戏 `id`。同名游戏不要按列表顺序猜。
- `bgm fill [--id ID]` 仅在每款游戏的标记目录顶层匹配文件名为 `BGM` 的 mp3、m4a、flac、ogg、opus、wav，忽略大小写。唯一且通过文件头检查才会标为 `would-set`。已有绑定（含失效）标为 `protected`，零个或多个候选分别标为 `no-match` 和 `ambiguous`，留给人工或 Agent 核对。
- `bgm fill --apply` 重新检查并绑定所有确定的候选。可用 `--id ID` 限定一款。仅记录本地路径，不下载、不复制或移动音频，不改游戏文件。命令不判断乐曲所属作品或是否有人声。

手工选定本作的本地音频时，用以下命令逐项预览、执行和复查。手动绑定还允许 WebM。文件应放在稳定位置。

```powershell
$id = '替换为 games 返回的游戏 ID'
$track = 'D:\Music\游戏名\Title Theme.flac'
& $v games --id $id
& $v bgm set --id $id --file $track
# 确认预览无误后再执行下面两行
& $v bgm set --id $id --file $track --apply
& $v games --id $id
```

写入相同路径返回 `unchanged`。要替换已有绑定，先重新查询并核对，然后在预览和执行时都加上 `--replace`。只加 `--replace` 仍是预览。

## 退出码

| 退出码 | Agent 如何处理 |
| --- | --- |
| 0 | 操作成功。检查 `applied`、`changed` 和各项状态，区分预览、无变化及实际写入。 |
| 2 | 参数有误，查 `help`。 |
| 3 | 未运行、连接中断或超时。先查 `status` 或按 ID 复查，超时不代表操作已取消。 |
| 4 | 正在扫描或写入冲突。重读状态，避免直接覆盖。 |
| 5 | 目标、配置、文件或操作异常。`PARTIAL` 时检查 `data.items` 或 `data.failedFolders`，已成功的项会保留。 |
