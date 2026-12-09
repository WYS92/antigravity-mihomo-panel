# Antigravity Mihomo 管理面板

在 Antigravity App 的 SSH 窗口里管理远程 Linux 主机上的 Mihomo 和 `clashctl` 订阅。

## 功能

- **代理开关**运行 `clashctl on` 或 `clashctl off`。绿色代表远程 Mihomo 服务已开启，白色代表已关闭。
- **导入订阅**支持 HTTP 和 HTTPS 链接。由 `clashctl` 从订阅响应或链接生成名称，重名时依次追加 `(1)`、`(2)`。相同链接只保存一份。
- **订阅列表**显示所有已下载的订阅。当前订阅以蓝色标出，点击订阅名可展开节点。更新和测速按钮在展开后仍可见。
- **手动测速**只在点击 **测连通** 时发起。绿色表示可用并显示延迟，红色表示不可用。面板保存每个节点最近一次明确的手动测速结果，重新打开时直接读取。
- **切换节点**可在当前订阅内点击节点切换，当前节点以蓝色标出。如果涉及多个手动策略组，可先选择目标组。

## 环境要求

- Antigravity App 2.34.0 或更新版本，使用 App 的 SSH 功能连接远程 Linux 主机。
- 远程主机已安装 Node.js 20+、Bash 和 `clashctl`，Mihomo 已配置同机可访问的 TCP 控制接口。
- 插件使用 `clashctl` 自带的 `yq`，默认从 `~/clashctl` 查找安装目录。若使用自定义路径，请在远程环境中设置 `CLASHCTL_HOME`。

## 安装

在运行 `clashctl` 的远程账户下，获取并解压本仓库，进入含 `plugin.json` 的目录，再运行以下命令。

```bash
agy plugin install .
```

如果远程主机没有 `agy`，也可以把完整插件目录复制到远程的 `~/.gemini/config/plugins/mihomo-panel`，或放到远程项目的 `.agents/plugins/mihomo-panel`。重新连接 SSH 后，在 Antigravity 左侧选择 **Plugins → Mihomo 代理管理**。 [插件安装文档](https://antigravity.google/docs/plugins/#manual-plugin-installation) · [SSH 文档](https://antigravity.google/docs/ssh/)

## 使用说明

1. 用面板顶部的开关启动远程 Mihomo，并按需导入或更新订阅。
2. 点开蓝色标记的当前订阅。如果有多个可用策略组，先选切换目标，再点要使用的节点。
3. 点 **测连通** 为已加载的节点测速。节点尚未有手动记录时，面板可显示 Mihomo 已有的最新测速结果。请求失败时保留已有结果。

插件从 `clashctl` 的 `profiles.yaml` 读取订阅列表，从 `runtime.yaml` 读取控制端口和访问密钥。测速、节点状态查询和切换使用同机的 Mihomo API。总开关控制远程服务，已打开终端中的代理环境变量由各自的 Shell 管理。 [Mihomo API](https://wiki.metacubex.one/en/api/)

## 本地数据

订阅链接、节点配置和控制密钥留在远程主机上的 `clashctl` 配置中。手动测速结果保存在插件数据目录；如果没有 `PLUGIN_DATA`，默认使用 `~/.local/state/mihomo-panel`，也支持 `XDG_STATE_HOME`。源码安装包只需要本仓库的文件。
