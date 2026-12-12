# 草稿恢复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 自动保存完成结果与设置，启动恢复，关闭前保护未保存修改。
**Architecture:** Rust drafts.rs验证/原子会话快照；bridge成功修改后保存、分离commit后保存；TS启动列表与恢复、草稿状态/位置节流、Window+Application关闭门控。
**Tech Stack:** NSH/Rust/serde_json/现有音频transport。
**Spec:** docs/superpowers/specs/2026-12-08-draft-recovery-design.md

## Global Constraints
- 不覆盖手动项目；失败不关窗口；恢复不自动播放；保留完整旧草稿。
- 初次导入dirty；分离完成即保存，不依赖UI轮询；不保存不完整任务。
## Review Focus
- 错误JSON/路径穿越/超大草稿不崩溃（storage测试）。
- 手动保存取消/失败与草稿失败不能关（UI mock真实流程）。
- 恢复错版本/缺主音频走定位；不覆盖当前会话（bridge测试）。
- 分离后台结束的快照独立于前台轮询（bridge检查及实际缓存分离验收）。
- 关闭或位置保存与处理中/源切换不互相覆盖（队列+Native串行快照）。

### Task1 原生持久化
- [x] drafts测试先红；实现有界读写/列表/独立id/原子文件替换；绿灯。
- [x] bridge导入、修改、恢复与保存标记测试先红；成功操作checkpoint及异步分离结果保存；绿灯。
### Task2 恢复及关闭交互
- [x] UI测试启动恢复、编辑草稿、关闭取消/保存失败/草稿关闭，先红。
- [x] 恢复列表、草稿状态、位置5秒刷新、Dialog关闭保护与quit事件接入，绿灯。
### Task3 交付
- [x] 全量verify、独立review及Mac真实恢复/关闭/分离缓存回归。
- [x] README/0.9.0 build10、完整包、内置依赖与签名检查。

## Ledger
- 使用brainstorming确认已授权范围，writing-plans记录，executing-plans inline实施。无Git仓库沿用工作区。

- Storage2项：快照/列表/损坏/路径限制/失败保留旧数据通过。native bridge补pending草稿A→普通项目B回归，旧实现失败，新实现通过。
- UI恢复测试通过实际native写入与恢复，启动列表仅限定本测试id隔离并行测试草稿；关闭取消/项目保存取消或失败/草稿写入失败保留窗口通过。
- 分离完成session嵌套draftError测试先红后绿，失败消息不再宣称已保存。
- 审查两Important已闭环。Ruling:重定位改变引用路径，dirty即使原false也置true，需更新用户项目。
- 原生Mac实际NCM已缓存整曲Mel分离→人声20%→130秒→关闭取消/保留→重开恢复，音轨/音量/位置/暂停通过；已有手动项目真实save+close后重开70%通过。
- 分离结果在meta+transport最终commit中同步dirty=true，避免commit和后台checkpoint间关闭时错误写clean的窄竞态。
- scripts/verify使用独立临时草稿目录，不污染用户最近列表。

- 最终全量20Python+72NSH通过，.nsh/recovery-verify-final.log；原生Mac2/2通过，.nsh/recovery-inspect-final.log（含Command-Q取消关闭）。
- 普通项目重定位另建草稿身份，避免覆盖此前打开歌曲的快照；恢复草稿重定位沿用原id。
- Application.setQuitMode(lastWindowClosed)使生产应用关闭唯一窗口后退出；原生测试入口仅将宿主设explicit以便一个测试内多窗口重开，产品无测试开关。
- 确认弹窗居中+遮罩，截图 recovery-close.png；启动/恢复截图 recovery-startup.png及recovery-restored.png。
- 初期开发测试生成80份合成素材草稿已移至 .nsh/development-draft-archive，未动真实音频。此后verify及Mac专项均隔离草稿目录。
- 发布包主程序及内置运行环境已构建，0.9.0 build10；首次整体签名系统EPERM，明确重试签名后成功，最终独立严格深度校验记录 .nsh/recovery-codesign-verified.log。包内runtime加载通过 .nsh/recovery-bundle-smoke.json。
