# NCM实验与自动导入

用户授权先对一首NCM做转换/解码/分离实验，成功后直接接入。原文件只读，不请求额外批准。

采用本机Rust预处理：检查CTENFDAM、有限长度字段、AES128ECB key区块及PKCS7、NCM流转换；忽略不需要的元数据/封面。根据解出的音频头识别MP3/FLAC，不信任扩展名/metadata。RustCrypto AES/SHA256，无外部openssl/Python转换依赖。参考PyPI ncmdump0.1.1（MIT）；不写封面标签。支持FLAC解码，以供真实NCM内含FLAC时使用。

转换位于Application Support/dev.rapbeat.practice/imported-ncm/<源内容SHA256>/original.mp3|flac；完整解码验证后原子发布，manifest校验源/输出内容，坏缓存重建；旧工程仍保持至载入成功。保存项目引用持久标准音频，重开无需转换；附加Ncm原唱也支持。转换不提取人声，后续沿用现有分离模型。

导入原唱/拖入NCM始终以转换后原唱作为主时间轴，加载NCM旁同名LRC及配套人声，自动查到伴奏时不替代本次原唱导入意图，以便可一键分离；提示发现配套材料可手动打开。不把NCM误识别为伴奏。选择器支持MP3/WAV/FLAC/NCM，歌词标题/歌手和LRC用源NCM名查找，不依赖缓存音频名。工程原始NCM来源记录在song? 若无必要不增加格式字段；显示歌曲title，并通过普通信息提示说明转换和配套材料。

错误：坏头/越界长度/无效密钥/坏padding/未知音频/截断→明确错误，原工程不变，临时文件清理。文件大小上限512MiB，音频上限沿用20分钟/480MB总解码约束。不批量转换用户目录。

验证：真实《回首》转换、完整解码/时长/LRC/30秒Mel分离；人工构造已知NCM fixture测试末尾非256对齐、跨块、无metadata、封面padding、损坏、缓存与完整decode失败；NSH界面从NCM到提取、取消、保存重开；全套回归与Mac完整签名包0.7.0。
