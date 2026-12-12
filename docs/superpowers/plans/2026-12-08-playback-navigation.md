# 全曲播放导航 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 两个模式均可清晰查看时长并跳转全曲。
**Architecture:** 新增progress.ts导航组件与navigation.ts解析/循环策略；App串行设置循环及seek，再同步细节视图。不改变Rust解码和音频时钟。
**Tech Stack:** NSH TSX/PanResponder、现有Rust transport。
**Spec:** docs/superpowers/specs/2026-12-08-playback-navigation-design.md

## Global Constraints
- 点击即定位；拖动松手提交且显示目标；输入回车或按钮提交；播放状态保持。
- 两种模式底部常驻；越出循环退出并提示；忙碌禁用；不改句子练习语义。
## Review Focus
- 末尾/负数/NaN/超时长输入不发无效请求（解析与UI测试）。
- 正在播放与循环外跳转，先关闭循环再seek且不暂停（原生边界UI测试）。
- 拖动结束用松手点，取消不提交且不被轮询抢回（组件手势测试）。
- 禁用状态与更换材料时不提交旧导航（组件和App source guard）。
- 最小窗口两种模式可操作（mac原生截图）。

### Task 1 导航策略及组件
- [x] 写navigation.test.ts及Progress.test.tsx，解析、点击/拖动/取消/忙碌断言，运行红灯。
- [x] 实现 src/navigation.ts 和 src/progress.tsx；显示完整时长、循环背景、拖动预览和时间输入。运行绿灯。
### Task 2 App整合
- [x] App.test.tsx增加全曲位置/循环外跳转/播放状态保持/切换模式测试，运行红灯。
- [x] 替换底部播放栏，新增globalSeek按source guard串行settings/seek，退出循环更新工程与提示，跟随视图。运行绿灯。
### Task 3 验收交付
- [x] 全量verify及Mac原生点击拖动输入/最小窗口检查；独立review。
- [x] README/版本0.8.0 build9；完整Mac打包、签名、包内runtime检查。

## Ledger
- 原工作区无Git仓库，沿用目录开发；用户明确批准执行，无额外审批停顿。已有0.7基线20Python+59NSH通过。

- UI/策略测试最初缺少模块失败，App集成测试因缺失进度入口失败；新手势取消回归先复现busy恢复旧drag，effect修复后通过。
- Ruling: 原生Mac普通点击需要onPress，PanResponder负责拖动；两者已通过实际原生交互验证。
- 旧status使用navigationEpoch/pending防覆盖，全曲导航串行settings→seek，保持原生playing。
- 原生Mac默认Window尺寸优先于test open参数；专用测试入口通过Window.setBounds实际缩至1100宽后断言，再验证全部操作。
- FollowPractice根部约束绘制范围，避免最小窗内容画到固定底部导航下面。
- 最终 ./scripts/verify：20 Python +66 NSH通过（.nsh/navigation-verify-final.log）；独立审查Important修复闭环。
- 原生Mac最终交互1/1通过，最小窗截图 navigation-follow-min.png 与 navigation-beat-min.png；20Python+66NSH最终通过。
- 打包首次在hf_xet原生依赖签名失败，单独重签成功；不重复复制运行环境，按同一清单重新签全部Mach-O并深度校验。包内运行环境模块加载检查通过（.nsh/navigation-bundle-smoke.json）。
- 最终0.8.0 build9完成，431内置Mach-O重新签名及codesign深度严格校验通过，记录 .nsh/navigation-sign-final.log。应用包 .nsh/out/Rap Beat.app。
