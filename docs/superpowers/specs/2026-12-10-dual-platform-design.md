# Mac / Windows 共用源码（已批准方案）

维护同一份 NSH TSX、Rust 业务逻辑和 Python 推理脚本，在对应系统原生编译。保留 Mac 数据路径和现有功能；Windows 第一版目标 x64、CPU 模型环境。Windows 二进制、外接设备和模型效果须在 Windows 验收，Mac 不声称完成 Windows 实测。

方案比较：两套项目会产生功能漂移；Mac 直接交叉封装不能验证 Windows Python DLL/音频；采用共享源码、少量平台适配、各自构建。用户已批准此路线。

平台模块统一数据/缓存目录、应用资源目录、开发解释器路径、无控制台 UTF-8 子进程、文件夹打开与定位。Mac 目录保持不变，Windows 使用 LOCALAPPDATA/Rap Beat，缺失时 USERPROFILE/AppData/Local。开发环境路径由 CARGO_MANIFEST_DIR 定位；发布包以 exe 邻近 resources/{beat,separation}-runtime 定位，禁止依赖构建电脑源码路径才能运行。

拖入文件的 URL 正确转换 Mac、Windows 盘符及 UNC。界面使用通用“打开文件夹/显示文件”文案，快捷键提示按平台显示。现有 mod 快捷键继续共用。

模型权重/协议共用，Python 与二进制依赖各自安装。保留现有 Mac 脚本；新增 PowerShell 环境、模型准备、验证、打包脚本。Windows 包包含可搬移 Python 3.11、两套隔离依赖（节拍+对齐 / 分离）、模型与许可；使用 uv 管理的 Python 本体复制而非复制不可搬移 venv 启动器。打包后导入和原生路由冒烟，成功才生成最终 ZIP。支持快速开发构建，但完整包禁止静默省略模型。

UTF-8 必须显式用于 Python JSON 文件和进程标准流。模型父进程存活检测兼容 Windows，强制退出不留分离进程。Windows 文件占用、替换保存及长路径需原生测试。现有项目 JSON 格式不变，跨机器音频绝对路径仍需重新定位；不增加自动迁移打包功能。

验证：跨平台纯路径/资源选择测试、文件 URL 测试、运行环境封装测试、中文 JSON 测试；Mac 全量及原生输出回归、完整签名包。Windows 提供一键验证命令和验收清单，不能把路径模拟测试作为 Windows 设备通过的证据。
