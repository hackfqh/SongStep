# 同一份源码构建 macOS / Windows

共享 NSH TSX 界面、Rust 音频/项目逻辑与 Python 模型脚本。平台差异集中在 `ext/rap-audio/src/platform.rs`：数据/缓存、资源定位、子进程和文件管理器。发布构建强制使用包内模型环境；开发构建使用源码 `.tools`。Mac 数据位置不变，Windows 使用 `%LOCALAPPDATA%\Rap Beat`，缺失时从 `%USERPROFILE%\AppData\Local` 定位。

## Windows 构建机

第一版目标 Windows 11 x64（NSH 自身最低 Windows 10 1809，完整模型组合尚未验证该最低版本）。安装 NSH **0.8.1**、Rust **1.97 或更高版本（MSVC x64）**、Visual Studio C++ Build Tools/Windows SDK、uv、Git（可选）。NSH 0.8.1 要求的最低 Rust 版本为 1.97。使用 PowerShell 7；在包含中文路径的目录也应可运行。复制源码，不复制 Mac `.tools`、`.nsh` 或 Python venv；`.tools` 由构建机重建。不要放到 Program Files 等不可写位置开发。

如果项目内 `.tools/rustup` 已安装 `1.97.0-x86_64-pc-windows-msvc`，Windows 脚本会自动使用该工具链。NSH 也可放在 `.tools/nsh`；便携版 PowerShell 7 可通过 `.tools/pwsh/pwsh.exe -File scripts/package-windows.ps1` 调用。

在项目根目录运行：

```powershell
pwsh -File scripts/setup-windows.ps1
pwsh -File scripts/verify-windows.ps1
pwsh -File scripts/package-windows.ps1
```

setup 使用 Python 3.11 与 CPU 版 PyTorch，保持节拍/对齐和分离两套不同依赖；安装官方权重并校验。分离权重与 Mac 相同，首次使用时按需下载。当前依赖锁源自 Mac，Windows 是否具备每个固定版本的 wheel 必须由 setup 实测；任何安装失败都停止，不静默跳过模型或更换依赖版本。若某个版本缺少 Windows wheel，应单独实验并生成经过验证的 Windows 锁文件，不直接解除全部版本约束。

开发运行：

```powershell
nsh run --target windows
```

完整打包默认再次执行测试；`-SkipTests` 仅用于同一代码已验证后的重复打包，不跳过包内 Python 和原生冒烟。结果：

- 程序目录：`.nsh/windows-package-<版本>/SongStep/`。
- 完整压缩包：`.nsh/out/SongStep-<版本>-windows-x64.zip`。
- 解压整个 ZIP，运行 `SongStep.exe`（实际名称由 NSH 生成）。不能只复制 exe。
- 发布包携带独立 Python 本体、site-packages、节拍及对齐权重、NLTK 数据与许可；不会要求终端用户安装 Python。
- NSH 先生成的中间 ZIP **不含模型环境**，不要分发。脚本只在完整组包、模块导入和发布 exe 原生诊断通过后生成最终 ZIP。

包内目录：

```text
应用目录/
  SongStep.exe
  resources/
    beat-runtime/
      python/python.exe
      site-packages/
      models/
      alignment-models/
      nltk-data/
      worker.py、align_worker.py、许可文件…
    separation-runtime/
      python/python.exe
      site-packages/
      separate_worker.py、parent_guard.py、配置与许可…
```

PowerShell 脚本和路径测试目前在 Mac 完成代码检查；Windows 原生构建、DLL、模型推理和设备结果仍须下面的实机验收确认。Mac 可继续运行 `./scripts/verify` 和 `./scripts/package-macos`。

## 发布前 Windows 原生验收

使用没有源码、开发 Python 或 uv 的普通 Windows 用户账户，把 ZIP 解压到新目录（覆盖中文和空格），确认：

1. 首次启动，设置/最近项目正常；保存设置、草稿、修改现有 .rapbeat 后重启恢复。标准用户可写，程序目录无需管理员写权限。
2. 拖入中文/空格文件名、盘符路径、UNC 网络共享（可用时）；MP3/FLAC/WAV/NCM 正常导入；打开文件夹和显示文件位置正常。
3. 原唱/伴奏/人声混音、各自音量、静音、跳转、循环、预备拍、节拍器正常。设备设置测试音、保存/重启、系统默认切换、USB/蓝牙拔插、设备丢失后暂停，不意外转扬声器。
4. 快速/小模型/主模型节拍分析可用，带中文歌词的中文与多语逐字对齐可用；不联网时已有模型照常运行。
5. Mel-Band 和 BS-RoFormer 首次下载、分离、取消、重启缓存复用；观察 CPU 时间与内存；强制结束主程序，Python 分离子进程应退出。
6. 关闭未保存修改、取消关闭、保留草稿、保存项目均正常；Alt+F4、Ctrl+O/Ctrl+S 和窗口缩放/高 DPI 正常。
7. 模拟输出盘断开、文件只读/被其他软件占用、目录无权限；操作失败提示明确，旧项目和音频保留。

系统默认设备在 Windows 按 WASAPI 默认多媒体角色选择。设备名相同无法安全区分时禁止猜测选择。GPU/CUDA、Windows ARM64、ASIO/独占低延迟模式不在本轮验证范围。

项目 JSON 格式两端共用，但包含音频绝对路径。跨机器复制项目须带上音频并重新定位；输出设备选择是本机设置，不随项目迁移。

SongStep 改名后仍沿用 `%LOCALAPPDATA%\Rap Beat` 与 `dev.rapbeat.practice`，保留已有草稿、设置、缓存和模型。项目扩展名仍为 `.rapbeat`。

## 0.16.1 分离模型修复与实机验收

进度写入对 Windows 短暂文件占用重试，进度快照无法替换时不中断模型下载或推理；读取进度允许删除共享。下载只对网络或内容错误重试，不把本地权限错误伪装为网络错误。移除了返回 404 的 Mel-Band 权重镜像，并通过 `.gitattributes` 保留两份内置配置各自的原始换行字节，避免 Windows Git 换行转换造成校验失败。

执行真实模型下载、固定 SHA-256 校验及两条音轨推理验证（约下载 1.45 GiB；数据隔离于 `.nsh`）：

```powershell
.tools/separate-python/Scripts/python.exe scripts/verify-separation.py
```

发布包离线验证使用独立输出目录，重新推理且只加载包内 Python/依赖：

```powershell
.tools/separate-python/Scripts/python.exe scripts/verify-separation.py --runtime .nsh/windows-package-0.16.1/SongStep/resources/separation-runtime --models .nsh/separation-acceptance/models --work .nsh/packaged-separation-acceptance --offline
```

同一验收脚本也支持 macOS：开发环境使用 `.tools/separate-python/bin/python`，传入发布运行时后自动选择 `python/bin/python3.11`；Windows 自动选择 `python/python.exe`。Mac 发布包验收示例：

```sh
.tools/separate-python/bin/python scripts/verify-separation.py --runtime .nsh/out/SongStep.app/Contents/Resources/separation-runtime --models .nsh/separation-acceptance/models --work .nsh/packaged-separation-acceptance --offline
```

本轮 Windows 验证通过：114 项 Rust/NSH 回归、33 项 Python 回归、Windows 实际文件占用恢复测试，以及两套模型的真实下载、SHA-256 校验和发布包离线推理。macOS 的解释器路径已做回归测试，本轮未执行 Mac 实机编译、签名或 MPS 推理验收。

脚本生成 2 秒双声道合成测试音频，高频并发读取进度文件，运行 Mel-Band 与 BS-RoFormer，检查两条输出的采样率、声道、帧数、有限采样及校验值。验收报告写入对应工作目录的 `report.json`。这验证下载与推理链路，不代表真实歌曲的主观分离音质评测。
