# Vnite CLI · Windows

`vnite-cli.exe` 随本分支的 Windows 安装包提供，位于 `Vnite.exe` 旁。先打开同一 Windows 用户的 Vnite，等游戏库加载完成。最小化到托盘也能用。命令通过本机命名管道访问正在运行的游戏库，不启动 Vnite，不要求打开界面，不单独运行服务。

## 先查询，再执行

以下 PowerShell 7 示例都只读。自定义安装时替换路径。`help` 在 Vnite 退出后也能用。

```powershell
$v = Join-Path $env:LOCALAPPDATA 'Programs\vnite\vnite-cli.exe'
& $v help
& $v status
& $v review pending
& $v scan
& $v games --query '9nine'
$missing = & $v games --missing-bgm | ConvertFrom-Json
if (-not $missing.ok) { throw $missing.error.message }
$missing.data.games | Select-Object id, name, directory, bgm
& $v bgm fill
```

每次调用向标准输出写一条 UTF-8 JSON。成功时读取 `version`、`ok` 和 `data`。失败时读取 `error.code`、`error.message` 以及可能存在的 `data`。当前协议版本为 `1`。`--json` 可以省略。扫描和配乐操作默认预览，也可显式传 `--dry-run`，与 `--apply` 互斥。

**沙箱中的 Agent** 如果托盘里的 Vnite 明明在运行，命令却找不到程序或返回 `NOT_RUNNING`，先检查当前进程的 `LOCALAPPDATA` 是否指向隔离目录。按宿主的权限流程，在同一 Windows 用户的正常会话里运行 `vnite-cli.exe status`。无需重新启动 Vnite、复制会话文件或直接访问数据库。

### 只检查新游戏和换过的背景

打开新版后，Vnite 会在启动扫描前记住本机已有游戏的背景。以后 Agent 整理游戏库时，先看 `status` 的 `data.review`。其中 `pending` 是待检查总数，`newGames` 和 `changedBackgrounds` 分别是新增和换图的数量。刚执行过扫描或导入时，再查一次。Vnite 不会自行唤醒 Agent。

```powershell
$queue = & $v review pending | ConvertFrom-Json
if (-not $queue.ok) { throw $queue.error.message }
$queue.data.items | Format-Table id, name, reason, hasBackground, bgm
```

按 `id` 确认作品。用 `art audit --id ID`、`art preview` 和下文的四屏预览检查实际画面。缺图或缺曲只是一条线索，按任务范围处理。以下示例只预览一款，先选定要处理的 ID。

```powershell
$id = '替换为待检查的游戏 ID'
$item = $queue.data.items | Where-Object id -CEQ $id
if (-not $item) { throw '这款游戏不在待检查列表中' }
if ($item.hasBackground) {
  $trial = & $v art frame --id $id --token $item.token --sheet | ConvertFrom-Json
  if (-not $trial.ok) { throw $trial.error.message }
  $trial.data.sheet.panels | Format-Table
}
& $v review done --id $id --token $item.token
```

- 检查通过后，在最后一条命令加 `--apply`，再用 `review pending --id ID` 复查。构图合适的游戏也可以直接确认。单纯浏览、预览和调构图都会保留待检查状态。重复确认返回 `unchanged`。没有整库确认操作。
- `token` 标识这款游戏和当时的背景。做增量检查时，给 `art frame` 和 `art set --kind background` 也带上它。换过图就重新取 `review pending --id ID` 和预览。遇到 `CONFLICT` 时先核对新画面，避免把旧图的设置套到新图上。
- 首次确认前的多次换图合并为一条 `new`。确认后换图、移除背景或补上缺图会产生 `background-changed`。相同内容、游玩记录、配乐、封面或 Logo 的单独变化不会重新排队。需要全库检查时仍可用 `art audit --issues` 和 `games --missing-bgm`。
- 扫描器只登记文件夹、还没指定启动程序时，只要本机标记目录存在，就能检查和补图。已指定的游戏路径失效时，相关条目会暂时跳过。移除或离线的本地游戏不会出现在待检查列表。
- 检查记录在本机用户数据目录的 `library-review.json`，只存版本、游戏 ID 和内容标记。清单按需比对，关闭再打开仍然有效。遇到 `REVIEW_UNAVAILABLE` 或 `pending: null` 时请检查文件及日志，保留原文件。此时仍能查游戏和扫描状态。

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

### 调整大屏构图

先用 `art preview` 看完整背景。人物偏到边缘时，用 `art frame` 指定原图中的焦点。原画已有游戏标题时，`--logo hide` 能隐藏额外叠加的 Logo。两项都只影响本机大屏。

```powershell
$id = '替换为 games 返回的游戏 ID'
& $v art frame --id $id
$trial = & $v art frame --id $id --x 61 --y 35 --sheet | ConvertFrom-Json
if (-not $trial.ok) { throw $trial.error.message }
$trial.data.sheet.panels | Format-Table
$image = 'data:' + $trial.data.sheet.mime + ';base64,' + $trial.data.sheet.base64
# 将 $image 交给图像查看工具，核对四幅画面后再执行
& $v art frame --id $id --x 61 --y 35 --apply
& $v art frame --id $id
```

- `--x` 从左往右，`--y` 从上往下，均为 0 至 100 的整数。举例来说，`--x 61` 选中了距原图左侧 61% 的位置。大屏只在需要裁切的方向上移动取景框。另一方向仍显示完整画面。
- 背景边缘印有发售日期或第二行标题时，`--inset '0,0,24,0'` 可以把底部 24% 排除在大屏取景范围外。按上、右、下、左给出四个整数百分比，每对相对边之和须小于 100。大屏在剩余区域按屏幕比例取景，焦点仍相对于原图。用 `--inset auto` 恢复完整范围。原图和封面保持原样。
- `--sheet` 将拟采用的背景裁切合成一张小尺寸 WebP，依次为 2560 × 1600、3840 × 2160、2360 × 1640 和 2622 × 1206。只含背景，方便检查人物和原图自带的文字。每行对应的屏幕、纵向位置和高度见 `data.sheet.panels`。自动取景时，缩略图采样和屏幕渲染可能有细微差别。这个选项禁止和 `--apply` 一起使用。
- `current` 和 `next` 分别是当前与计划中的设置。省略选项保留原值，单独恢复可用 `--x auto`、`--y auto`、`--inset auto` 或 `--logo auto`。用 `--reset` 预览整项重置，确认后加 `--apply`。重置不能同时指定坐标、边界或 Logo。
- 每项设置只匹配同一游戏、同一张背景。换图后自动忽略旧设置。写入会即时刷新大屏，原图、游戏数据库和云同步内容保持不变。若遇到 `INVALID_LAYOUT`，先检查 Vnite 用户数据目录中的 `big-picture.json`。命令不会覆盖无法解析的文件。

## 退出码

| 退出码 | Agent 如何处理 |
| --- | --- |
| 0 | 操作成功。检查 `applied`、`changed` 和各项状态，区分预览、无变化及实际写入。 |
| 2 | 参数有误，查 `help`。 |
| 3 | 未运行、连接中断或超时。先查 `status` 或按 ID 复查，超时不代表操作已取消。 |
| 4 | 正在扫描或写入冲突。重读状态，避免直接覆盖。 |
| 5 | 目标、配置、文件或操作异常。`PARTIAL` 时检查 `data.items` 或 `data.failedFolders`，已成功的项会保留。 |
