<div align="center">
  <h1>Antigravity Mihomo 管理面板</h1>
  <p><strong>在 Antigravity 的 SSH 侧栏里管理 Linux 服务器上的代理与订阅</strong></p>
  <p>Antigravity App 2.34+ · Node.js 20+ · Linux SSH · <a href="LICENSE">MIT</a></p>
  <p>
    <a href="#界面预览">界面预览</a> ·
    <a href="#主要功能">主要功能</a> ·
    <a href="#安装与更新">安装与更新</a> ·
    <a href="#配置与数据">配置与数据</a> ·
    <a href="CHANGELOG.md">更新日志</a>
  </p>
</div>

在 Linux 服务器上通过 SSH 使用 Mihomo，测试节点连通性、更新或删除订阅，往往要反复敲命令。节点不通时，还要查找可用节点、确认策略组，再手动切换。

打开面板就能查看远程代理状态、订阅和上次测速结果。可以点击 **切换** 启用另一条订阅，也可以展开当前订阅并点选节点。

## 界面预览

面板按代理服务、订阅和节点分组，支持浅色和深色主题。蓝色标记当前订阅和当前节点，绿色表示节点可用，红色表示节点不可用。

| 浅色主题 | 深色主题 |
| --- | --- |
| ![浅色面板中的代理端口和展开的示例订阅](docs/images/panel-light.png) | ![深色面板中的当前节点和测试结果](docs/images/panel-dark.png) |

## 主要功能

| 操作 | 面板行为 |
| --- | --- |
| **开关与端口** | 运行 `clashctl on/off`，显示混合端口或单独的 HTTP、SOCKS 端口。 |
| **导入订阅** | 粘贴 HTTP 或 HTTPS 链接。重名时追加 `(1)`、`(2)`，相同链接只保存一份。 |
| **更新订阅** | 更新所选订阅。Mihomo 关闭时从服务器直连下载，服务保持关闭。 |
| **切换订阅** | 在另一条订阅旁点 **切换**。面板会展开新订阅并刷新节点。Mihomo 关闭时切换只更新配置。 |
| **删除订阅** | 点 **删除** 并确认，移除订阅链接和已下载的配置。删除当前订阅前，先在面板中切换到另一条。 |
| **手动测速** | 点击 **测连通** 后，Mihomo 分别测试每个已加载节点。下次打开面板时读取上次明确的手动结果。 |
| **切换节点** | 展开当前订阅，再点选节点。如果有多个可用的手动策略组，可以先选目标组。 |

## 安装与更新

### 环境要求

- 使用 Antigravity App **2.34.0+** 连接远程 Linux 主机。
- 在安装 `clashctl` 的远程账户下操作。需要 Node.js **20+**、Bash 和可从同一主机访问的 Mihomo TCP 控制接口。
- 插件使用 `clashctl` 自带的 `yq`。安装目录默认为 `~/clashctl`，可用 `CLASHCTL_HOME` 指定其他路径。

### 交给 AI 安装

连接目标服务器后，把这段指令粘贴到 Antigravity 的 SSH 聊天中。

```text
请在当前 SSH 连接的 Linux 服务器上安装 Mihomo 代理管理插件。
仓库地址 https://github.com/WYS92/antigravity-mihomo-panel
先检查当前远程账户是否有 Node.js 20+、Bash 和 clashctl。
如果有 agy，请执行以下命令。
agy plugin install https://github.com/WYS92/antigravity-mihomo-panel
如果没有 agy，请按 README 的手动安装说明处理。
访问私有仓库时，请使用已有的 GitHub 授权，缺少权限时提示我登录授权。
安装后请核对 plugin.json 中的版本，并告诉我从哪里打开面板。
```

### 手动安装

在目标服务器的远程终端中运行。

```bash
agy plugin install https://github.com/WYS92/antigravity-mihomo-panel
```

已有本地副本时，也可以从包含 `plugin.json` 的目录运行 `agy plugin install .`。没有 `agy` 时，把完整插件目录放到远程的 `~/.gemini/config/plugins/mihomo-panel` 或远程项目的 `.agents/plugins/mihomo-panel`。安装完成后重新连接 SSH，在左侧 **Plugins → Mihomo 代理管理** 打开。 [Antigravity 安装文档](https://antigravity.google/docs/plugins/#manual-plugin-installation) · [SSH 文档](https://antigravity.google/docs/ssh/)

### 更新

使用安装时的方式获取新版，再重新连接 SSH。手动安装的副本可以用新版插件文件覆盖。

## 配置与数据

| 数据 | 位置 |
| --- | --- |
| 订阅列表和订阅地址 | `$CLASHCTL_HOME/resources/profiles.yaml` |
| 控制接口、访问密钥和端口 | `$CLASHCTL_HOME/resources/runtime.yaml` |
| 上次手动测速结果 | `PLUGIN_DATA` 指定的目录，或 `$XDG_STATE_HOME/mihomo-panel`，默认 `~/.local/state/mihomo-panel` |

测速由 Mihomo 通过对应节点访问测试地址。更新订阅依赖远程服务器能访问对应链接；在代理关闭时，这意味着订阅地址需要能直连。 [Mihomo API](https://wiki.metacubex.one/en/api/)

## 协议与反馈

- 许可证见 [LICENSE](LICENSE)。
- 安全问题报告见 [SECURITY.md](SECURITY.md)。
- 界面分组和 README 导航参考了 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)。
