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

### 检查和补全图片

`art audit` 按本机已安装的游戏逐一读取封面（`cover`）、背景（`background`）和 Logo（`logo`）的附件信息。忽略界面用于补位的其他图片。指定 `--id ID` 或 `--kind KIND` 可缩小范围。

```powershell
$report = & $v art audit --issues | ConvertFrom-Json
if (-not $report.ok) { throw $report.error.message }
$report.data.items | Select-Object name, kind, status, width, height, hasAlpha, belowTarget, id
```

`checked` 和 `attention` 分别统计检查过和建议复看的图片位置数。一款游戏最多计三项。省略 `--issues` 可以取得全部结果。

- `missing` 表示没有对应附件。`unreadable` 表示无法读取文件或解析图片头。`present` 表示可以读取尺寸，完整解码需使用预览。
- `belowTarget` 用来筛选尺寸。参考值为封面高度 2400 像素、背景 3840 × 2160、Logo 长边 600 像素。缺图、读不到图片、尺寸不足或 Logo 无透明通道都会列入复查。尺寸无法判断清晰度、是否放大过或素材来源。

先核对作品和画面。预览最长边 768 像素，小图不放大。返回值为 `data.mime` 和 `data.base64`，可交给支持图片输入的调用方。不会生成临时图片。缺失的图片会返回 `NOT_FOUND`。

```powershell
$id = '替换为 games 返回的游戏 ID'
$kind = 'background'
$preview = & $v art preview --id $id --kind $kind | ConvertFrom-Json
if ($preview.ok) {
    $image = 'data:' + $preview.data.mime + ';base64,' + $preview.data.base64
}
$file = 'D:\Art\游戏名\key visual.webp'
& $v art set --id $id --kind $kind --file $file
```

`art set` 支持静态 JPEG、PNG 和 WebP，单个输入不超过 32 MiB、2500 万像素，Logo 需有可见主体和透明背景。预览返回 `current` 和 `candidate`。核对无误后加入 `--apply`。已有图片须在预览和执行时都加 `--replace`。相同内容返回 `unchanged`，写入前记录发生变化会返回 `CONFLICT`。完成后用 `art audit --id ID` 或 `art preview` 复查。

图片按 WebP 存入游戏库。普通模式和大屏会收到更新通知。启用库同步时，图片可能同步到其他设备。命令不联网选图、不自动放大，也不修改导入的源文件。

## 退出码

| 退出码 | Agent 如何处理 |
| --- | --- |
| 0 | 操作成功。检查 `applied`、`changed` 和各项状态，区分预览、无变化及实际写入。 |
| 2 | 参数有误，查 `help`。 |
| 3 | 未运行、连接中断或超时。先查 `status` 或按 ID 复查，超时不代表操作已取消。 |
| 4 | 正在扫描或写入冲突。重读状态，避免直接覆盖。 |
| 5 | 目标、配置、文件或操作异常。`PARTIAL` 时检查 `data.items` 或 `data.failedFolders`，已成功的项会保留。 |
