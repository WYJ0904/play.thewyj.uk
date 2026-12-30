# V1.0 发布与回退

唯一正式仓库为 [WYJ0904/play.thewyj.uk](https://github.com/WYJ0904/play.thewyj.uk)。品牌提交 5f631f6 和 round-logo.svg 保留。源码源自 70aadb9 及其后的本地验收与修复工作。公开导入不含内部交接提示或过期录像。开发历史在项目方本地单独存档，不覆盖公开历史。

## 发布

1. 在干净候选检出执行 README 构建和资源核对。留存提交、环境、锁文件摘要、七个构建文件的大小及 SHA-256。
2. 准备空闲机器、Chromium、FFmpeg 与 FFprobe，在环境变量 P5_PREVIOUS_DIST 指定 70aadb9 的原始 dist 绝对路径，运行 `node qa/run.js full --serial`。检查 summary.json、失败样本、听感、手机待测项、帧时序及报告。未提供旧版时只能验证合成升级。
3. Actions 仅验证与归档，不自动发布。确认同一 SHA 的真实工作流成功。将 xianju-提交值 产物下载至独立目录，只部署其中 dist。核对 evidence-build.json、本地、CI 与预览字节。
4. 只向独立 Pages 项目 play-thewyj-uk 提交，带仓库名、提交值和分支。关闭自动分支发布，避免未验收的提交接入正式站。预览使用非 main 分支，执行 `node qa/release-site.js https://预览主机 新证据目录 dist`。
5. 核对用户试听结论及其他发布条件，保留 main 历史，标记 v1.0.0。正式部署前重新核对项目归属、分支、域名和 DNS。将同一产物发布到 main，对 Pages 地址先验收，再关联唯一的 play.thewyj.uk，核验证书后执行 `node qa/release-site.js https://play.thewyj.uk 新证据目录 dist`。保存各次部署 ID、CI 链接和站点检查结果。

## 回滚

先核对账户、项目名、目标域名和 ID。若存在此前已验证的生产部署，只在本项目 Pages 的 Deployments 选择对应成功的生产部署并执行 Rollback。也可使用已归档且通过校验的原构建，保持所有文件原样重新发布。

```sh
wrangler pages deploy dist --project-name play-thewyj-uk --branch main --commit-hash <已验证的提交值>
node qa/release-site.js https://play.thewyj.uk <全新证据目录> dist
```

首发没有更早的正式版本。保留已验证的相同构建和首次生产部署 ID 作为后续回退基线，不能将预览 ID 当作生产回滚目标。首发域名验证失败先停止切换，核实新建的目标绑定和记录后仅撤回本次新建的关联。不得覆盖其他 DNS 或退到未验收的旧开发版。复核 HTTPS、资源、存档续局、PWA 离线重启和页面控制台。

Service Worker 按内容摘要校验安装。旧标签退出前可能继续使用旧快照，关掉该站全部标签再重新打开验证。不得通过删除站点数据、清除 IndexedDB 或改变规则版本绕过迁移问题。

## P7 交接

V1.0 只支持本地算法对局。后续若获得独立授权，应另行设计服务端权威规则、身份与可见投影、重连及版本兼容，沿用本版合法命令、幂等、隐藏信息与离线存档测试。当前没有联机服务、登录、充值或跨设备同步。
本次公开快照导入自本地开发提交 5459faa60b646a7311d3d230e078aa0c39a9920e，树对象 163e2ae6756f38059b392eb1f58e42e670907396。
