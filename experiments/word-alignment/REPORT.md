# 本机字词对齐对照实验

日期：2026-12-07，Apple Silicon Mac，CPU四线程。原素材只读，完整歌词和模型输出仅在忽略的`.nsh/word-experiment`，不复制音频到项目。

两条路线：stable-ts 2.19.1 + OpenAI Whisper base多语；WhisperX 3.8.6 alignment-only + jonatasgrosman/wav2vec2-large-xlsr-53-chinese-zh-cn（固定revision 99ccb2737be22b8bb50dcfcc39ad4d567fb90cfd）。PyTorch 2.8.0，依赖见analysis/alignment-lock.txt。

按LRC选两首各三句（含中英混合、重复yeah及非演唱Verse标注），初试允许句前0.6s、句后0.2s观察是否误对齐。`positiveUnits`只是有正时长的模型单元数；stable-ts有合并词，WhisperX是字符，因此两者计数及分数都不能直接比较。

| 歌曲/行索引 | stable-ts 耗时 | 正时长/异常单元 | WhisperX 耗时 | 正时长/异常单元 |
|---|---:|---|---:|---|
| On The Way / 0 | 1.771s | 18 / 2 | 6.882s | 22 / 1 |
| On The Way / 2 | 0.351s | 20 / 0 | 4.123s | 33 / 4 |
| On The Way / 7 | 0.328s | 25 / 0 | 0.924s | 26 / 1 |
| 随心所欲 / 0 | 0.313s | 5 / 2 | 0.362s | 22 / 3 |
| 随心所欲 / 1 | 0.292s | 14 / 0 | 0.357s | 23 / 1 |
| 随心所欲 / 4 | 0.569s | 2 / 8 | 0.377s | 19 / 0 |

## 观察与决定

- stable-ts对重复词有零时长；非演唱Verse行出现大量零时长，不能显示为可靠时间。多汉字词与英文碎片保持模型实际分组，不人为均分。
- 中文CTC能输出汉字时间，但生僻字“陌”不在词表；英文可以被通配符强行匹配并出现零分时间，因此纯中文模型不用于英文句子。分数高也不代表识别内容正确。
- 已知LRC存在疑似错字/重复字，仍可能被强制模型分配正时长。需要显示低分提示，试听校正文本再重跑，而非声称有时间就正确。
- 采用自动路由：纯中文先CTC，含拉丁字母用stable-ts；中文缺字/低质再尝试多语。可手选两方式。非演唱标注过滤、正时长/顺序/父句边界/原文覆盖/低分比例检查不过则回退句级。重跑回退保留已有手校字词。
- 产品裁切使用精确句范围，避免把LRC前后另一句纳入而产生“完整”结果；这也意味着原LRC切掉了首字时需要先调整句首再对齐。不会自动把词推到规则拍点。

无人工逐字真值，未进行听觉逐字标注，不能报告准确率、毫秒精度或宣称比另一模型更准。这是可运行性与异常检测实验。首次模型/Numba加载会使耗时增加；表中共享进程与应用每次独立辅助进程的耗时不同。

## 重现

先执行`./scripts/setup-alignment`；实验权重固定地址和SHA-256见`analysis/alignment-models.json`。
`.tools/align-python/bin/python experiments/word-alignment/run.py stable`与`... run.py whisperx`输出局部结果；脚本不改源素材。
`./scripts/inspect-words`在真实Mac窗口导入两首、选句、触发推理、检查有字词或明确回退并截图。模型推理不联网、不上传音频。


## 产品验收

两首真实macOS窗口测试通过，覆盖中文、多语、重复词和非演唱标注回退。完整应用0.4.0内置模型验收在阻断socket连接的进程中运行，确认torch/stable_whisper/whisperx均从.app自身加载；全新缓存批量输入得到中文ready、多语ready、歌手标注fallback，耗时16.83秒。这里ready表示通过结构和质量门槛，仍需试听确认，不等于人工准确率。完整包约2.2GB，签名深度/严格校验通过。42项应用/Rust、13项Python通过。
