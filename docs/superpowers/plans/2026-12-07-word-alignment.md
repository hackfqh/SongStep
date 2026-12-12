# 字词对齐 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在已知歌词句内生成可校正字词时间，低质量回退句级。
**Architecture:** alignment-only Python worker离线推理；Rust事务合并结果和缓存；NSH字词高亮/校正；继承句级主时间轴。
**Tech Stack:** NSH0.8.1、Rust、Python3.11、PyTorch2.8、stable-ts2.19.1/Whisper base、WhisperX3.8.6/中文wav2vec2。
**Spec:** docs/superpowers/specs/2026-12-07-word-alignment-design.md

## Global Constraints
- 不上传素材；不伪造均分时间；原始素材只读；旧项目兼容。
- 两种模型仅本地载入，版本/权重固定。单句最长30s、300可发音字符。
- ready结果完整覆盖原文/有序/正时长/父句内；其他回退句级，未确认。
- trackTime=masterTime+offset；编辑文本、边界、音轨、偏移时使相关结果失效。

## Review Focus
- 重复词、非演唱标注、零时间、英文通配符不能显示为可靠逐字。
- 缓存损坏/旧音轨/文本变更不能错误复用。
- 句边界、offset、不同采样率不能映射错主时间。
- 模型失败/超时/缺失不得损坏句级/旧对齐数据。
- 逐字小范围编辑/整体偏移/保存恢复不留下失效时间。

### Task 1: 离线推理与质量验证
Files: analysis/align_worker.py, tests/analysis/test_align.py, scripts/setup-alignment, analysis/alignment-lock.txt, experiments/word-alignment/REPORT.md.
Interfaces: run(input{source,offset,duration,lines[{index,start,end,text}],engine},weights,cache)->{results[{index,words?,alignment}],cached,elapsedSeconds}; engine auto/chinese/multilingual; stdout JSON only.
- [x] 写失败测试：原文切分、零时间/缺字/不认识字母、偏移、静音、缓存损坏及回退；实现且运行unittest。
- [x] 两首6片段试验，报告模型分数不可比、无真值，固定依赖和下载清单。

### Task 2: 原生协议与项目失效
Files: song.rs, bridge.rs, alignment.rs, engines.rs, tests/song.rs.
Interfaces: LyricLine optional words/alignment; alignLyrics route{engine,index?}返回Session及摘要；只成功后事务提交，与snapshot一致；runtime复用Python本地路径。
- [x] 写失败测试：旧项目、文字/时间/分数边界、失效语义；实现校验/快照/子进程10分钟超时/缓存返回检查。
- [x] 保存和模型失败保持旧数据，完整cargo测试。

### Task 3: 字词展示与修正
Files: lyrics.ts, follow.tsx, word-alignment.tsx, timeline.tsx, App.tsx, UI tests.
Interfaces: word editor update不改句级；模型结果仅待确认；更改句/附件使模型结果失效。
- [x] 写失败测试：offset移动words、编辑失效、单元校正拒绝越界、成功/回退UI。
- [x] 集成引擎/本句及全部对齐/高亮/局部20ms校正/确认/清除，NSH check与完整verify。

### Task 4: 真实验收和交付
Files: scripts/word-inspect.tsx, inspect-words, bundle-analysis.py, README.md, nsh.json.
- [x] 本地真实两首、包含中文和多语/非演唱回退验证，截图检查。
- [x] 独立代码审查，重要问题测试修复；0.4.0完整包、签名校验和内置模型推理检查。

## Ledger
- 用户已经授权按推荐路线实验和接入；不再请求routine审批。
- 无Git仓库，直接在共享工程工作，不建worktree/提交；计划和结果记录保留此处。
- 使用brainstorming和writing-plans梳理；执行技能inline，TDD逐项并最终独立review。

- Task 1 complete: 两引擎各6片段实验、结构/覆盖/异常回退验证；模型和依赖固定版本、SHA、许可证已记录。
- Task 2 complete: Rust数据兼容/失效/快照提交/子进程超时；缺失人声按已加载轨回原唱。公共入口引擎误校验已RED→GREEN修复。
- Task 3 complete: 自动/中文/多语，本句/全曲；字词高亮、定位、20ms修正、确认/清除；父句编辑失效、整体平移保留真实时差并撤销确认。
- Ruling: 自动中文模型不认识字或低质时再试多语；结果可能合并汉字，不均分。代价是无法保证所有汉字独立时间。
- Ruling: 有效推理fallback保留已有有效字词并摘要说明；进程/协议错误不提交。代价是重跑失败后仍需用户评估保留的旧参考。
- Ruling: 按句精确裁切；master=actualCropTrackStart+relative-offset。原LRC切掉首字需先修句边界；模型不擅自扩展覆盖相邻句。
- Independent final review: 修复公共入口错误、损坏缓存/越界/预确认缓存、NLTK本地验证并禁下载、缺失人声遮住原唱；README已更新。无延后minor。
- Verification: 42应用/Rust和13Python通过；两首真实Mac模型测试通过（中文、多语、Verse标注回退）。最终布局复验与完整离线应用打包进行中。

- Task 4 complete: 最终布局两首真实窗口通过；0.4.0构建5约2.2GB，签名通过；包内Python+两种模型在阻断socket、全新cache下批量推理得到ready/ready/fallback，未从开发环境导入模型包。
