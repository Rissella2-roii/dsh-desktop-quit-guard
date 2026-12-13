# 退出确认 · Desktop quit guard

一个 DeepSeek Harness 桌面版插件：在 **设置 → 通用** 增加一个开关，让窗口关闭按钮先问你要哪种退出方式。

- **默认关闭**：点窗口 X → 询问「最小化到系统托盘，还是完全关闭？」；选托盘就留在后台，选完全关闭就退出。取消用右上角 ✕。
- **打开开关**：点窗口 X → 只确认「是否完全关闭 DeepSeek Harness？」。
- 询问框由应用内页面渲染（不是 Windows 系统对话框），跟随应用主题、字体和圆角，和「已归档会话」这类内置弹窗同一套外观。

## 截图

![设置 → 通用里的开关](docs/settings-row.png)

关闭窗口时（开关关闭，默认）：最小化到托盘，还是完全关闭？

![关闭窗口时的询问](docs/dialog-tray-or-quit.png)

打开开关后：只确认是否完全关闭。

![打开开关后的确认](docs/dialog-full-quit.png)

## 为什么需要一个补丁

DSH 插件运行在 Host 子进程里，拿不到 Electron 主进程的窗口 `close` 事件；而「点 X 最小化到托盘」正是主进程在处理的。所以这个项目由两部分组成：

1. **插件**（本目录）：通用设置里的开关、偏好存储、询问框界面；
2. **补丁脚本**（`tools/`）：给已安装的 `resources/app.asar` 里的 `lib/main.js` 打一个很小的补丁 —— 关闭时向页面发一个事件、等页面回答，再决定隐藏还是退出。

补丁只改 `lib/main.js` 这一处逻辑，其余两万多个文件在写入前会逐条哈希校验，任何不一致都会中止；原始文件备份在 `resources/app.asar.original`。

## 安装

1. **安装插件**：DSH → 设置 → 插件 → 添加插件 → 选择本目录（`package.json` 所在这一层）→ 启用。
2. **打补丁**：完全退出 DSH（**托盘图标右键 → 退出**，关闭窗口只是最小化，不算退出），然后双击 `tools\install-quit-guard.cmd`。
   - 脚本会等待 DSH 退出（若还开着）、自动备份、逐条校验、写入补丁，最后询问是否重新打开 DSH。
3. 打开 **设置 → 通用**，找到「彻底关闭 DeepSeek Harness」开关。

> 先双击脚本、DSH 还开着也完全可以：脚本会一直等到 DSH 退出再继续。

## 卸载

1. 设置 → 插件 → 禁用或移除本插件。
2. 完全退出 DSH，双击 `tools\restore-quit-guard.cmd`，从备份恢复原始 `app.asar`。
   - 如果备份的版本与当前安装不一致（例如 DSH 升级过），脚本会拒绝还原并说明原因，避免把外壳降级。

## 兼容性与注意事项

- **仅 Windows 桌面版**；在 DeepSeek Harness Desktop `0.2.2-rc.5` 上测试通过。
- 外壳版本不同、找不到目标代码时，脚本会**拒绝修改**并提示，不会猜测。
- **DSH 升级/重装会覆盖 `app.asar`**，补丁随之失效（插件和开关值保留），重新运行一次 `install-quit-guard.cmd` 即可。
- 需要 Python 3：优先使用 DSH 自带运行时（`~/.dsh/dsh-runtimes/*/dependencies/python` 或安装目录的 `resources/runtime/primary-runtime/dependencies/python`），其次 PATH 里的 `python` / `py`；也可以用环境变量 `DSH_PYTHON` 指定。
- 若插件被禁用或页面不可用，外壳会退回 **Windows 系统对话框** 兜底，不会卡住关闭流程。
- 改动只限本机安装目录，不联网、不收集任何数据；插件只在本机回环地址上读写一个偏好文件（`<DSH_HOME>/desktop-quit-guard.json`）。

## 文件结构

```
package.json                 DSH bundle 清单（dsh.bundle + dsh.client）
cordis.patch.yml             插入插件行（id: desktop-quit-guard）
index.js                     Host 半：偏好文件 + /plugins/desktop-quit-guard/state
client.js                    Client 半：通用设置行 + 询问框
locale/{en,zh}.json          插件商店标题与描述
icon.svg                     插件图标
tools/install-quit-guard.cmd 打补丁（等待退出 → 备份 → 校验 → 写入 → 可选重启）
tools/restore-quit-guard.cmd 从备份还原
tools/install-quit-guard.ps1 上面两个脚本的实现
tools/patch-desktop-quit-guard.py  ASAR 读写与补丁逻辑
tools/desktop-quit-guard.snippet.js  注入外壳的代码（询问框协议 + 原生兜底）
```

## English

A DeepSeek Harness Desktop plugin that makes the window close button ask first: **minimize to the system tray** or **quit completely**. The question is rendered by the app's own UI (same theme and controls), not by a native Windows message box.

- Settings → General → “Fully close DeepSeek Harness”: off (default) asks tray vs. quit on every close; on only confirms a full quit.
- A small, reversible patch to the installed `resources/app.asar` (`lib/main.js`) is required, because plugins cannot intercept the Electron main process's window close. The script backs up the archive, verifies every entry, and refuses unknown shell versions. Restore with `tools\restore-quit-guard.cmd`.
- Windows only; tested with DSH Desktop 0.2.2-rc.5. Application updates replace `app.asar` — re-run the installer afterwards.

## License

MIT. Not affiliated with DeepSeek.
