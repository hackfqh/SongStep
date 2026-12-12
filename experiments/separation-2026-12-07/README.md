# 原唱分离实验：On The Way

这是用户批准的独立实验，未接入正式软件、未重新打包应用。实验只读取用户原始材料；输入与参考音频的 SHA-256 在导出后重新核对一致。所有处理本地完成，没有上传音频。

## 直接试听

在 Rap Beat 0.5.0 中选择「打开练习项目」，或把下面文件拖到工作区：

- `试听-Mel-Band RoFormer.rapbeat`
- `试听-BS-RoFormer.rapbeat`
- `试听-已有提取结果.rapbeat`

工程均关联相同原唱片段、本地LRC截取和对应两轨，默认混音为伴奏80%、人声25%、总音量80%。「试听原唱／试听伴奏／试听人声」可对照听。「伴奏＋人声」可逐渐调小人声检查跟练。不要只因音量大就判断更好；静音人声后听原唱残留，单听人声时听字头、气声和乐器漏入，再混合试听。

范围为原曲00:20–00:50，共30秒；工程时间00:01.11是原曲00:21.11的第一句。最后一句被片段终点截断。歌词仅沿用已有LRC，没有重新对齐。单独处理片段的边界与整曲处理不完全相同，试听优先关注中间各句。

已有参考文件是“带和声伴奏／去和声人声”，本次模型目标是“全部人声／伴奏”，任务不同；已有结果不是标准真值。没有干净原始分轨，不能报告SDR或客观音质名次。本次也未做人的主观听感评级，需要用户试听再确认适合自己的模型。

## 实测

机器：Mac mini M1，8GiB统一内存，arm64，macOS 27.2.1。工具：audio-separator 0.49.1、PyTorch 2.13.0。两种模型在MPS上使用native_fp16，batch1、8秒窗口、overlap2、不启用编译，分别在新进程中串行运行。

| 最终实验 | Mel-Band RoFormer / Kimberley Jensen | BS-RoFormer / Viperx 317 |
|---|---:|---:|
| 模型权重 | 870.8 MiB | 609.7 MiB |
| 模型加载（已下载） | 3.98秒 | 1.98秒 |
| 首次推理30秒音频 | 42.92秒 | 85.28秒 |
| 进程总时间 | 50.69秒 | 90.61秒 |
| 进程峰值RSS | 1.07 GiB | 1.32 GiB |
| 采样到的MPS driver占用峰值 | 2.55 GiB | 2.40 GiB |

下载不计入以上时间。首次推理包含冷启动、准备和清理。另一次未校正输出比例的初测分别为42.47秒、99.21秒，见`initial-normalized-metrics.json`；不把它们和最终实验混在一起平均。并非严格重复基准，不能保证整曲按相同比例耗时。RSS与Metal统计在统一内存上可能重叠，不能相加，也不是整机峰值；Metal每250ms采样，可能漏过短时峰值。两个模型串行运行均未发生OOM，但这不构成整曲或同时运行其他模型的内存保证。

两组输出均为44.1kHz双声道，各1,323,000帧；没有裁剪开头静音。伴奏＋人声重建输入的RMS误差约4e-9，证明这次导出保留相对比例，不证明分离质量。

最终文件复核通过：全部样本有限、长度与采样率一致，重新从WAV读回后的双精度重建误差约5.4e-9；三个工程的相对路径均有效，源素材哈希未改变。真实Mac界面测试3/3通过：每份工程可加载原唱/人声，混音跟练可播放、静音/恢复人声、播放中切换原唱/人声/混音并暂停。测试文件为`.nsh/separation-inspect.test.tsx`，未修改试听工程。

## 发现与建议

1. **本机可行性已验证**。优先以Mel-Band作为正式接入的默认候选：本次速度约为BS的两倍，作者权重页面标注MIT。BS可保留为备选，最终音质选择由试听决定。
2. **要统一处理音量余量**。原曲MP3解码后的峰值约1.0409。工具默认会限制输入和每轨峰值，初测导致两轨相加不能保持原音量比例。最终实验统一以0.5输入增益分离，再统一乘2恢复，确认内部没有触发逐轨归一化。保存为float WAV保留峰值超过1的样本；现有应用按总音量与分轨增益播放。正式集成应按输入和输出共同计算余量，不能分别归一化两轨。
3. **本次普通两轨分离不等于去主唱保留和声**。后者需要另外的主唱／和声模型实验。
4. **正式环境要隔离依赖**。新工具要求的Torch与现有节拍/字词环境不同；实验使用`.tools/separate-python`，没有升级原环境。工具构造函数即使调用数组接口也要求FFmpeg；实验只在专用子类跳过这个检查，SoundFile负责WAV读写。正式产品需要选择规范的解码/导出依赖方案。
5. **模型许可分开处理**。audio-separator代码是MIT；Mel模型作者页面也标注MIT。BS具体权重的完整分发条款尚未确认，不能只根据工具代码许可认定可随安装包分发。
6. 后续接入建议：导入原唱→选择模型/首次下载→可取消后台分离→校验并原子保存两轨→自动关联现有混音与歌词界面。需补整曲测试、取消恢复、磁盘空间和模型失败处理；本次不改正式产品。

## 文件与复现

- `inputs.json`：素材路径、切片范围、源文件SHA-256。
- `results.json`、各模型的`metrics.json`：最终实测数据；`.log`是原始日志。
- `original.wav`、`existing-*.wav`、`melband/*.wav`、`bsroformer/*.wav`：可直接用播放器打开的试听文件。
- `requirements-lock.txt`：本次完整依赖版本。
- `prepare.py`、`download.py`、`download-wheels.py`、`run.py`、`export.py`：仅实验脚本，不由正式软件调用。

依赖与模型已在项目`.tools`缓存。复现核心处理（依次执行，避免同时加载模型）：

```sh
.tools/align-python/bin/python experiments/separation-2026-12-07/prepare.py
.tools/separate-python/bin/python experiments/separation-2026-12-07/run.py melband
.tools/separate-python/bin/python experiments/separation-2026-12-07/run.py bsroformer
.tools/separate-python/bin/python experiments/separation-2026-12-07/export.py
```

实验权重SHA-256：

- Mel：`87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e`
- BS：`5b84f37e8d444c8cb30c79d77f613a41c05868ff9c9ac6c7049c00aefae115aa`

来源：

- https://github.com/nomadkaraoke/python-audio-separator/tree/v0.49.1
- https://github.com/nomadkaraoke/python-audio-separator/blob/v0.49.1/audio_separator/model-checksums.json
- https://huggingface.co/KimberleyJSN/melbandroformer （原作者同哈希权重、模型卡MIT）
- https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models
