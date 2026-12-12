# 原唱分离 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 原唱导入后本地一键提取伴奏人声并保存恢复。
**Architecture:** 独立Python worker，Rust受管后台任务和原子会话替换，NSH轮询进度；模型按需校验下载，结果持久化。
**Tech Stack:** NSH0.8.1 / Rust / audio-separator0.49.1 / Torch2.13
**Spec:** docs/superpowers/specs/2026-12-07-separation-design.md

## Global Constraints
- 不上传/修改原音频；旧项目默认backing、melband。
- 同一时间轴、两轨同增益、取消失败保留会话。
- 正式模型配置固定校验，输出持久目录，独立运行环境。
## Review Focus
- 取消/退出与完成竞争不能提交过期结果。
- 模型残缺/断网/磁盘不足不留下可误用输出。
- 导入原唱无伴奏仍能试听，不能标成可用伴奏。
- 设置队列/工程切换不能被完成响应覆盖。
- 打包后不依赖开发目录，已有离线权重能工作。

### Task 1: worker与数据
- [x] 先写失败Python单测：hash缓存、输出校验、共同gain、事务失败保留，再实现worker/manifest。
- [x] Project新字段兼容/验证测试先失败，再实现字段。
### Task 2: 后台任务与桥接
- [x] 原唱无伴奏导入测试先失败；任务状态/取消/事务测试先失败，再实现受管进程与桥接。
- [x] 持久素材输出与保存恢复、新伴奏重分析、歌词保护。
### Task 3: UI与交付
- [x] UI先写失败测试，再添加模型选择/提取/进度取消/原唱状态。
- [x] 真实两模型片段与默认整曲、Mac UI保存重开；独立review。
- [x] 回归、README、独立运行时打包0.6.0、签名验证。

## Ledger
- 用户要求直接接入，已有方案获批；inline执行，不再请求流程批准。无Git仓库，沿现有工作目录开发。
- 接口预检：worker输入source/engine/outputRoot/status，输出manifest；Rust完成后返回Session给现有openSource/FollowPractice。
- TDD记录：Python初次因worker缺失失败；Project因新字段缺失失败；bridge原唱测试因无配套伴奏旧错误失败。UI首轮因平台声明错误失败，修正测试平台后原唱状态/模型选择通过；相关界面已存在，未将测试配置错误当作功能红灯证据。
- Ruling: 原唱先由现有Rust decoder生成受管float WAV再交Python — Symphonia与SoundFile的MP3编码延迟处理不同 — 增加临时PCM磁盘开销，保留旧工程坐标。
- Ruling: 分离完成先基于新伴奏快速分析，用户可再手动选small/full — 避免取消被另一个不可取消beat worker拖住 — 不自动复用旧精细分析方式。
- 独立review的4个Important均已处理：重采样向上取整并补48007@48k→44107用例；统一解码；共享子进程句柄stop同步kill/wait并加父进程watchdog；完成阶段改快速分析。Minor：保留候选warnings、cache键纳入YAML哈希。
- 最新`./scripts/verify`：20项Python、52项Rust/UI全部通过。输出`.nsh/separation-verify.log`。
- 正式worker真实30秒测试通过。`./scripts/inspect-separation`最终通过两模型、取消重试、音量保持、保存重开，截图`.nsh/screenshots/separation-ready.png`已检查。一次回归因构建期间磁盘不足触发保护，清理项目生成缓存后重跑通过；原工程未被覆盖。
- 默认整曲Mac测试`.nsh/separation-full.test.tsx`通过：On The Way，播放器时间轴279.1444898秒，12,310,272帧，MPS推理373.46秒、worker总383.89秒；整套UI测试7分8秒（加载/播放/静音/保存重开）。保存工程`.nsh/separation-full.rapbeat`。
- 包内独立Python/runtime worker真实推理通过；父进程退出后真实worker终止检查通过。已将校验后的开发权重复用到本机正式Application Support模型目录（APFS clone），正式应用无需开发路径。
- 运行环境与素材输出持久路径已写README；完整包使用APFS clone封装节省磁盘，仍逐个签名Mach-O，不将权重打包。
- 最终`./scripts/package-macos`成功：0.6.0/build7，431个原生二进制签名，`codesign --verify --deep --strict`再次通过。包内worker/manifest/lock/许可与最终源码哈希一致；整曲工程三轨路径均存在。交付`.nsh/out/Rap Beat.app`。
