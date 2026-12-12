# 原唱歌词跟练 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 导入原唱、伴奏、人声及LRC，以句级参照进行循环跟练。
**Architecture:** Rust负责素材配对、LRC解析、持久化和采样时钟播放；NSH负责歌词/波形/搜索与修正；无新增推理模型。
**Tech Stack:** NSH 0.8.1、Rust/Symphonia/serde、现有Python仅实验。
**Spec:** docs/superpowers/specs/2026-12-06-song-follow-design.md

## Global Constraints
- 原始素材只读；NCM不解密；仅MP3/WAV；旧项目兼容。
- 句级时间待试听确认，不承诺逐字或演唱评分。
- 可选轨时长差<=0.25s；同一采样时钟；总样本<=120,000,000。
- 网络仅显式歌词搜索，禁止上传音频。

## Review Focus
- 歌名NBSP、重名、多候选不应错误配对。
- LRC空行、offset、多时间及越界不可形成错误句范围。
- 可选轨缺失/导入失败不能破坏已打开项目。
- 音轨切换、预备拍及循环不能跳时间或对错轨。
- 搜索失败或旧异步结果不能覆盖已经编辑/更换的歌词。

### Task 1: 素材与歌词数据
**Files:** Create ext/rap-audio/src/song.rs, tests/song.rs; modify project.rs/lib.rs/decode.rs.
**Interfaces:** Song {title,artist,original?,vocal?,lines,draft,lyricsSource}; AudioAsset {source,offset}; LyricLine {start,end,text,confirmed}; discover(path)->Candidate; parse_lrc(text,duration)->ParsedLyrics; Project.song optional.
- [x] 写失败测试：LRC元数据/offset/重复/空白结束、多时间、纯文本草稿、越界；原曲/分离轨精确匹配与多候选；旧项目兼容与无效歌词拒绝。
- [x] 实现解析、扫描及验证，运行 ./scripts/cargo test。

### Task 2: 音轨播放与原生接口
**Files:** Modify transport.rs/bridge.rs; create song_bridge.rs; extend tests.
**Interfaces:** importSongPath/openSong, attachTrack(path,kind), importLyrics(text/path), songInfo; Session includes track waveforms/available tracks; track route sets backing/original/vocal, status returns track.
- [x] 写失败测试：不同采样率/偏移采样，切换不改游标，循环/预备；坏附件和缺失轨恢复。
- [x] 接入事务式素材加载及保存恢复；同长门槛与样本上限；运行Rust核心/NSH检查。

### Task 3: 跟练UI与搜索
**Files:** Create src/follow.tsx, src/lyrics.ts, src/lyrics-search.ts, tests; modify App.tsx/model.ts/timeline.tsx.
**Interfaces:** phraseRange(project,line)->{start,end}; lyric selection/edit/settings use existing serialized queue; FollowPractice props provide session/playback/route/update/seek/loop callbacks.
- [x] 写失败测试：句首不吸附、句前引入、歌词偏移边界、当前句/下一句、搜索结果校验及过期/失败不覆盖。
- [x] 实现本地歌词导入/纯文本定位、跟练视图、原唱/伴奏/人声切换、波形、句循环/预备、句首修正和联网搜索。
- [x] 完整NSH/Rust/Python回归。

### Task 4: 真实验收与交付
**Files:** scripts/song-inspect.tsx; README.md; experiments/song-follow/REPORT.md; nsh.json.
- [x] 用真实On The Way原唱/伴奏/人声/LRC导入、试听切轨、修句与循环；截图检查。
- [x] 按执行技能进行一次独立代码审查，修复重要问题并回归。
- [x] package-macos、codesign验证，版本0.3.0。

## Execution ledger
- Workspace没有Git仓库；遵循现有目录工作，不创建worktree或提交。进度记录于此，原素材不拷入工程。
- Experiment complete: experiments/song-follow/metrics.json，两首MP3与重组音轨三点偏移均0，相关性0.9972–0.9992；现成LRC可用于句级试验。
- Interfaces checked: optional Project.song -> transport -> Session -> FollowPractice，共用伴奏秒数，附件偏移为 trackTime=masterTime+offset。

- Task 1 complete: LRC解析、精确配对和旧项目兼容；Rust定向RED→GREEN。
- Task 2 complete: 多采样率共用时钟、偏移取样、事务加载、缺失附件回退；新增附件预算限制RED→GREEN。
- Task 3 complete: 本地LRC/草稿定位/显式联网选择、跟练和校正；网络503保留原歌词测试通过。
- Ruling: 采用小节边界引入，允许上一句尾，保留预备拍相位；代价是练一句可能先听到上一句尾。音轨偏移和歌词偏移独立。
- Ruling: 本批已有LRC，先复用其句级时间，不安装对齐/转写模型；代价是需要试听校正，不能提供逐字精度。NCM不可播放，需标准音频。
- Independent review: 无Critical；修复草稿重叠、原唱误当伴奏、缺失其他附件阻止附加；整体偏移清空选句避免写回旧时间；片段预备与用户循环预备偏好分离。
- Review declined rulings: 标题匹配保留Live/Remix且多候选不猜选，但未建立歌手指纹，须试听确认；搜索只展示候选、不自动替换，用户显式选择才应用；真实验收由执行者负责。无延后minor。

- Task 4: 两首真实窗口验收均通过；完整36项应用/Rust和5项Python通过。LRCLIB实查HTTP200但该歌曲无结果，保留本地LRC方案。版本0.3.0构建4，完整应用打包完成，包含两种Beat This模型及独立Python，codesign --verify --deep --strict通过。
