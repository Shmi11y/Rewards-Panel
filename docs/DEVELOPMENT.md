# 开发文档

安装和启动步骤见 [README 的源码运行说明](../README.md#从源码运行)。

## 目录结构

```
RewardsApp/
├─ desktop.py            无边框窗口外壳：单实例、几何记忆、图标、快捷方式
├─ scheduler.py          定时守护（独立进程，无窗口常驻）
├─ Rewards.bat           Windows 启动器
├─ Run-Task.bat          静默跑一次任务（开机自启脚本会调它）
├─ panel/
│  ├─ server.py          本地 HTTP 接口 + 静态服务（127.0.0.1:8765）
│  ├─ accounts.py        账号存取、DPAPI 加解密、生成 .env
│  ├─ schedule.py        定时设置：模式、多时间点、跳过今天、开机启动项
│  └─ index.html         全部界面（单文件，无框架无构建）
├─ browser-assistant/    Tampermonkey 用户脚本
├─ launcher/            Windows 便携启动器和恢复工具源码
├─ tools/               打包与冒烟测试
├─ assets/               图标（png/ico）与生成脚本
├─ docs/                 开发文档和界面截图
├─ app/                  上游任务引擎与依赖，不入库
├─ browser/              Patchright Chromium，Windows 桌面版按需下载，不入库
└─ data/                 运行时数据，不入库
   ├─ .env               账号配置（工具读取）
   ├─ accounts.json      账号表（Windows 使用 DPAPI 加密密码字段）
   ├─ sessions/          登录会话（SQLite）
   ├─ config.json        任务与节奏配置
   ├─ schedule.json      定时设置
   └─ prefs.json         界面偏好（主题、窗口尺寸）
```

## 本地接口

下表列出常用面板接口。请求需携带本地令牌，可通过 `Cookie: rw_token=<令牌>` 传递。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/status` | 运行状态、余额、动作、错误、缓存体积 |
| GET | `/api/actions?limit=800` | 动作记录，可指定返回条数 |
| GET/POST | `/api/config` | 读取或保存单项任务设置 |
| POST | `/api/config/batch` | 批量保存任务设置 |
| GET | `/api/accounts` | 账号列表（脱敏） |
| POST | `/api/accounts/*` | `login` `update` `remove` `switch` `toggle` `bulk` |
| GET/POST | `/api/schedule` | 读取 / 保存定时；另有 `/api/schedule/skip` |
| GET | `/api/logs?lines=800` | 日志（含级别标记） |
| POST | `/api/run` `/api/stop` | 开始 / 停止任务，可带 `{"only":"邮箱"}` 只跑一个账号 |
| GET | `/api/selftest` | 环境自检与应用版本 |
| POST | `/api/cache/clean` | 清理缓存 |
| POST | `/api/window/close` | 关闭窗口（桌面模式下可用） |

## 本地调试

修改后端后重启面板服务。前端位于 `panel/index.html`，保存后刷新页面即可查看改动。

在 PowerShell 中读取本地令牌并查询运行状态。

```powershell
$token = (Get-Content data\.api-token -Raw).Trim()
Invoke-RestMethod -Uri "http://127.0.0.1:8765/api/status" -Headers @{ Cookie = "rw_token=$token" }
```
