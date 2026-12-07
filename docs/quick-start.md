# 快速启动说明

## 一键打开工作台

在 Windows 上双击项目根目录的 `start-workbench.bat`。

脚本会依次完成以下操作：

1. 启动恢复中心和主工作台。已有服务运行时直接复用。
2. 等待 `http://127.0.0.1:19336/health` 返回就绪状态。
3. 使用默认浏览器打开本地招聘工作台。

工作台地址是 <http://127.0.0.1:19336/>。恢复中心地址是 <http://127.0.0.1:19339/>，用于查看服务状态和处理连接恢复。

## 命令行启动

```powershell
npm run workbench:start
```

只启动并等待服务，不自动打开浏览器：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-workbench.ps1 -NoBrowser
```

## 首次使用

1. 先执行 `npm run company:login`，在专用 BOSS 窗口中完成招聘账号登录。
2. 执行 `npm run company:status`，确认招聘端页面已通过校验。
3. 双击 `start-workbench.bat`，进入工作台查看候选人会话和人工待办。

工作台和恢复中心只监听本机地址。其他电脑无法直接访问这两个 `127.0.0.1` 地址。服务启动后如果页面显示需要登录，请在专用 BOSS 窗口完成扫码或验证，再回到工作台查看状态。

## 启停与排查

```powershell
npm run service:status
npm run service:stop
npm run service:start
```

启动脚本超时后，打开恢复中心查看当前状态和诊断信息。运行日志位于 `.local/service/`，其中可能包含本地业务运行记录，不要提交到 Git。
