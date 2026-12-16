import {filePathFromUri,shortcutHint} from "./src/platform";
import { computed, keymap, mount, cleanup, Scroll, signal, Text, View } from "nsh";
import { Window,Application } from "nsh/desktop";
import { Input,Dialog,Slider } from "nsh/base";
import { RapAudio } from "rap-audio";
import { adjacentBeat, anchorDownbeat, calibrate, engines, engineLabel, beatNumber, barAt, beatAt, clamp, clock, colors as c, filename, snap, type Engine, type Playback, type Project, type Session } from "./src/model";
import { Timeline } from "./src/timeline";
import { FollowPractice, createFollowState } from "./src/follow";
import { Action, Toggle } from "./src/ui";
import {ProgressBar,JumpToTime} from "./src/progress";
import {leavesLoop} from "./src/navigation";
import {CloseProtection,type DraftSummary} from "./src/recovery";
import {PracticeLibrary,PracticeManager} from "./src/library";
import {SettingsDialog,type StorageSettings} from "./src/settings";
import {StartupProjects} from "./src/startup";
import {ListenPractice} from "./src/listen";

const field = { backgroundColor: c.bg, color: c.text, borderWidth: 1, borderColor: c.line,
  borderRadius: 7, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 };
const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
const caption = { color: c.muted, fontSize: 12 };

let handleWindowClose:()=>void=()=>{};
function App() {
  const followState=createFollowState();
  const mode = signal<"listen"|"sing"|"rhythm">("listen");
  const followMode = computed(()=>mode()==="sing");
  const importOpen=signal(false),analysisOpen=signal(false);
  const session = signal<Session | null>(null);
  const playback = signal<Playback>({ position: 0, playing: false, countRemaining: 0 });
  const busy = signal("");
  const selectedEngine = signal<Engine>("fast");
  const message = signal("");
  const error = signal("");
  const missing = signal("");
  const help = signal(false);
  const calibration = signal(false);
  const dirty = signal(false);
  const recovery=signal<DraftSummary[]>([]),recentLoading=signal(true),recentFailed=signal(false);
  const draftStatus=signal(""),closePrompt=signal(false),closeWorking=signal(false);
  const appSettings=signal<StorageSettings|null>(null);
  const activeDraft=signal(""),libraryOpen=signal(true),compact=signal(false);
  const managing=signal<DraftSummary|null>(null);
  let quitRequested=false;
  let lastDraftAt=0,lastDraftPosition=-1;
  let draftPolling=false;
  const bars = signal(4);
  const division = signal(2);
  const follow = signal(true);
  const browse = signal(0);
  const bpmText = signal("");
  const markerText = signal("");
  const loopStartText = signal("");
  const loopEndText = signal("");
  const undo = signal<Project | null>(null);
  let requestQueue = Promise.resolve();
  let polling = false;
  let closed = false;
  let navigationPending=0;
  let navigationEpoch=0;
  const separationJob=signal<any>(null);
  let lastSeparationPoll=0;

  const project = () => session()!.project;
  const span = computed(() => session() ? Math.min(project().duration, bars() * 240 / project().bpm) : 10);
  const viewStart = computed(() => {
    if (!session()) return 0;
    const desired = follow() ? playback().position - span() * 0.22 : browse();
    return clamp(desired, 0, Math.max(0, project().duration - span()));
  });
  const activeBeat = computed(() => session() ? Math.floor(beatAt(project(), playback().position) + 0.001) : -1);
  const displayedBeat = computed(() => {
    if (!session()) return -1;
    if (playback().countRemaining > 0) {
      return Math.floor((240 / project().bpm - playback().countRemaining) * project().bpm / 60 + 0.001) % 4;
    }
    return beatNumber(project(), playback().position);
  });
  const nextMarker = computed(() => session()?.project.markers
    .filter(m => m.time >= playback().position - 0.15)
    .sort((a, b) => a.time - b.time)[0] || null);

  async function request(route: string, body: unknown = {}): Promise<any> {
    const result=JSON.parse(await RapAudio.request(route, JSON.stringify(body)));
    const snapshot=result?.session||result;
    if(snapshot?.draft){
      draftStatus.set(`草稿已自动保存 · ${new Date(snapshot.draft.updatedAt).toLocaleTimeString()}`);
      lastDraftAt=Date.now();lastDraftPosition=playback().position;
      recovery.set([...recovery().filter(d=>d.id!==snapshot.draft.id),snapshot.draft].sort((a,b)=>b.updatedAt-a.updatedAt));
      if(route!=="draftRename")activeDraft.set(snapshot.draft.id);
    }
    if(route==="audioTest"||route==="preferencesSave"){if(session()){const status=JSON.parse(await RapAudio.request("status","{}"));patchPlayback(status);if(status.error)showError(status.error);}}
    if(snapshot?.draftError){draftStatus.set(snapshot.draftError);showError(snapshot.draftError);}
    return result;
  }
  function showError(e: unknown) { error.set(String(e).replace(/^Error: /, "")); }
  function patchPlayback(data: Playback) { if (!closed && data) playback.set(data); }
  function updateSettings(patch: Partial<Project> | ((p: Project) => Partial<Project>), remember = false) {
    if (!session() || busy()) return;
    const source = project().source;
    requestQueue = requestQueue.then(async () => {
      if (!session() || project().source !== source) return;
      const original = project();
      const changes = typeof patch === "function" ? patch(original) : patch;
      let next = { ...original, ...calibrate(original, changes) };
      try {
        const applied=await request("settings", next);
        if(applied?.project)next=applied.project;
        patchPlayback(applied);
        if (remember) undo.set(original);
        session.set({ ...session()!, project: next });
        if (next.bpm !== original.bpm) bpmText.set(String(next.bpm));
        dirty.set(true);
      } catch (e) { showError(e); }
    });
  }
  async function runAction(label: string, action: () => Promise<void>) {
    if (busy()) return;
    busy.set(label); error.set(""); message.set("");
    try { await requestQueue; await action(); } catch (e) { showError(e); }
    finally { if (!closed) busy.set(""); }
  }
  async function openSource(route: string, body: unknown = {}) {
    const sourcePath=(body as {path?:string})?.path||"";
    await runAction(route === "openProject" ? "正在打开练习项目…" : /\.ncm$/i.test(sourcePath)?"正在转换 NCM 并载入原唱…":route==="openSong"||route==="importOriginalPath"?"正在导入原唱，NCM 将自动转换…":"正在解码并分析音频…", async () => {
      navigationEpoch++;
      if(session())await request("pause");
      playback.set({...playback(),playing:false,countRemaining:0});
      await flushDraft();
      const result = await request(route, { ...(body as object), engine: selectedEngine() });
      if (!result) return;
      if (result.missingSource) { missing.set(result.missingSource); return; }
      applySession(result,route);
    });
  }
  function applySession(result:any,route:string){
      activeDraft.set(result.draftId||result.draft?.id||"");
      session.set(result); mode.set(result.project.song?.lines?.length?"sing":result.referenceWaves?.original?"listen":"rhythm"); playback.set({ position: result.position||0, playing: false, countRemaining: 0,track:result.track||"backing" });
      followState.selected.set(-1);followState.wordSelected.set(-1);followState.edit.set(false);followState.showBeats.set(false);followState.separationExpanded.set(false);followState.searchToken++;followState.searching.set(false);followState.results.set([]);followState.draft.set("");followState.searchMessage.set("");
      followState.title.set(result.project.song?.title||"");followState.artist.set(result.project.song?.artist||"");
      selectedEngine.set(result.project.engine || "fast");
      bpmText.set(String(result.project.bpm));
      loopStartText.set(result.project.loopStart.toFixed(3)); loopEndText.set(result.project.loopEnd.toFixed(3));
      dirty.set(result.dirty??route === "relocate"); missing.set(""); browse.set(0); follow.set(true); undo.set(null);
      calibration.set(false);analysisOpen.set(false);help.set(false);
      if (result.warnings?.length) error.set(result.warnings.join("；"));
      message.set(result.restoredDraft?"已恢复草稿，请试听后继续练习。恢复时保持暂停。":result.importNotice || (result.project.engine === "fast" && result.analysis.confidence < 0.3
        ? "节奏线索较少，请手动确认 BPM 和第一拍。" : "分析完成。试听后确认小节第一拍。"));
      if(compact())libraryOpen.set(false);
  }
  async function selectPractice(id:string,play=false){
    if(busy())return;
    if(id===activeDraft()&&session()){
      if((play&&!playback().playing)||(!play&&playback().playing))await togglePlayback();
      if(compact())libraryOpen.set(false);return;
    }
    await runAction("正在切换练习…",async()=>{
      navigationEpoch++;if(session())await request("pause");playback.set({...playback(),playing:false,countRemaining:0});
      await flushDraft();
      const result=await request("draftRestore",{id});
      if(result.missingSource){missing.set(result.missingSource);return;}
      applySession(result,"draftRestore");
      if(play){patchPlayback(await request("play"));message.set("已从上次位置继续播放。");}
    });
  }
  async function managePractice(route:string,body:object){
    await runAction("正在更新练习列表…",async()=>{
      if(route==="draftDuplicate"){
        navigationEpoch++;if(session())await request("pause");playback.set({...playback(),playing:false,countRemaining:0});await flushDraft();
      }
      const result=await request(route,body);
      if(result.project)applySession(result,route);
      if(result.removed)recovery.set(recovery().filter(d=>d.id!==result.removed));
      if(result.clearedPending)missing.set("");
      managing.set(null);
    });
  }
  async function openSettings(){
    if(busy()||closePrompt()||appSettings())return;
    await runAction("正在读取设置…",async()=>appSettings.set(await request("preferencesRead")));
  }
  async function reanalyze() {
    if (!session()) return;
    const engine = selectedEngine();
    await runAction(`正在使用${engineLabel(engine)}分析伴奏…`, async () => {
      await request("pause");
      playback.set({ ...playback(), playing: false });
      const result = await request("reanalyze", { engine });
      session.set(result);
      bpmText.set(String(result.project.bpm));
      undo.set(null);
      dirty.set(true);
      const d = result.project.detection;
      message.set(`${engineLabel(engine)}已应用 · ${d.elapsedSeconds.toFixed(2)} 秒${d.cached ? " · 使用本机缓存" : ""}。请试听确认第一拍。`);
    });
  }
  async function togglePlayback() {
    if (!session() || busy()) return;
    requestQueue = requestQueue.then(async () => {
      try { patchPlayback(await request(playback().playing ? "pause" : "play")); }
      catch (e) { showError(e); }
    });
    await requestQueue;
  }
  function seek(seconds: number) {
    if (!session() || busy()) return;
    const position = clamp(seconds, 0, project().duration);
    playback.set({ ...playback(), position, countRemaining: 0 });
    requestQueue = requestQueue.then(async () => { try { patchPlayback(await request("seek", { position })); } catch (e) { showError(e); } });
  }
  function globalSeek(seconds:number) {
    if(!session()||busy()||!Number.isFinite(seconds))return;
    const source=project().source;
    const position=clamp(seconds,0,project().duration);
    navigationEpoch++;navigationPending++;
    error.set("");
    requestQueue=requestQueue.then(async()=>{
      if(closed||!session()||project().source!==source)return;
      try {
        const outside=leavesLoop(project(),position);
        if(outside){
          const result=await request("settings",{...project(),loopEnabled:false});
          session.set({...session()!,project:result.project});dirty.set(true);
        }
        patchPlayback(await request("seek",{position}));
        browse.set(clamp(position-span()*.22,0,project().duration));follow.set(true);
        message.set(`${outside?"已退出循环，":""}已跳转到 ${clock(position)}`);
      }catch(e){showError(e);}
    }).finally(()=>{navigationPending--;});
  }
  function selectLoop(start: number, end: number) {
    const p = project();
    const a = clamp(start, 0, p.duration - 0.01), b = clamp(end, a + 0.01, p.duration);
    loopStartText.set(a.toFixed(3)); loopEndText.set(b.toFixed(3));
    updateSettings({ loopStart: a, loopEnd: b, loopEnabled: true });
  }
  function applyBpm(value = Number(bpmText())) {
    if (!Number.isFinite(value) || value < 30 || value > 300) { error.set("BPM 应在 30–300 之间"); return; }
    bpmText.set(String(Math.round(value * 100) / 100));
    updateSettings({ bpm: value }, true);
  }
  function addMarker() {
    const p = project();
    const label = markerText().trim() || "开口";
    if (p.markers.length >= 500) { error.set("最多保存 500 个开口标记"); return; }
    const time = snap(p, playback().position, division());
    updateSettings(current => ({ markers: [...current.markers, { time, label }].sort((a, b) => a.time - b.time) }));
    markerText.set("");
  }
  async function save():Promise<boolean> {
    if (!session()) return false;
    let saved=false;
    await runAction("正在保存…", async () => {
      const result = await request("save");
      if (result) { dirty.set(false); message.set(`已保存到 ${result.saved}`);saved=true; }
    });
    return saved;
  }
  function cancelClose(){closePrompt.set(false);quitRequested=false;Application.cancelQuitRequest();}
  function finishClose(){RapAudio.stop();if(quitRequested)Application.quit();else Window.get("main")?.close();}
  async function flushDraft(){
    await requestQueue;
    if(session())await request("draftCheckpoint");
  }
  async function requestClose(quit=false){
    quitRequested=quitRequested||quit;
    if(closeWorking()||closePrompt())return;
    closePrompt.set(true);closeWorking.set(true);
    try{
      await requestQueue;
      if(!busy()&&!dirty()){await flushDraft();finishClose();}
    }catch(e){showError(e);draftStatus.set(`草稿未保存：${String(e)}`);}
    finally{closeWorking.set(false);}
  }
  async function keepDraftClose(){
    if(closeWorking()||(busy()&&!separationJob()))return;
    closeWorking.set(true);
    try{
      if(separationJob())RapAudio.stop();
      await flushDraft();finishClose();
    }catch(e){showError(e);draftStatus.set(`草稿未保存：${String(e)}。窗口已保留，请重试或手动保存项目。`);}
    finally{closeWorking.set(false);}
  }
  async function saveAndClose(){
    if(closeWorking()||busy())return;closeWorking.set(true);
    try{if(await save()){await flushDraft();finishClose();}else if(error())draftStatus.set(`保存失败：${error()}。窗口已保留。`);}
    catch(e){showError(e);draftStatus.set(`保存失败：${String(e)}。窗口已保留。`);}
    finally{closeWorking.set(false);}
  }
  handleWindowClose=()=>{void requestClose();};
  const stopQuitListener=Application.on("quitRequest",()=>{void requestClose(true);});
  async function loadLibrary(){
    recentLoading.set(true);recentFailed.set(false);
    try{
      const result=await request("draftList");if(closed)return;
      const merged=new Map(recovery().map(d=>[d.id,d]));
      for(const d of (result.entries||[])){if(!merged.has(d.id)||merged.get(d.id)!.updatedAt<=d.updatedAt)merged.set(d.id,d);}
      recovery.set([...merged.values()]);
      if(result.invalid)showError(`${result.invalid} 份草稿损坏或版本不受支持，已保留原文件；可恢复其他草稿。`);
    }catch(e){if(!closed){recentFailed.set(true);showError(`无法读取草稿：${String(e)}`);}}
    finally{if(!closed)recentLoading.set(false);}
  }
  void loadLibrary();

  async function followAction(route: string, body: unknown = {}) {
    if(route==="separationStart"){await startSeparation();return;}
    await runAction(route==="alignLyrics"?"正在本机对齐字词，请稍候；长歌曲可先对齐本句…":"正在处理跟练材料…", async () => {
      if(route==="alignLyrics"){await request("pause");playback.set({...playback(),playing:false,countRemaining:0});}
      const result=await request(route,body);if(!result)return;
      if(route==="track"){patchPlayback(result);if(result.project){session.set({...session()!,project:result.project});dirty.set(true);}return;}
      session.set(result);dirty.set(true);if(route==="importLyrics"||route==="openLyrics")mode.set("sing");
      if(result.track)playback.set({...playback(),track:result.track});
      if(route==="importLyrics"||route==="openLyrics") {followState.selected.set(-1);playback.set({...playback(),playing:false,countRemaining:0});}
      if(result.warnings?.length)error.set(result.warnings.join("；"));
      if(result.alignmentSummary)message.set(result.alignmentSummary);
    });
  }
  async function startSeparation(){
    if(!session()||busy())return;
    busy.set("正在准备本地分离…");error.set("");message.set("");
    try{
      await requestQueue;await request("pause");playback.set({...playback(),playing:false,countRemaining:0});
      const job=await request("separationStart",{model:project().separationEngine||"melband"});
      if(!closed)separationJob.set(job);
    }catch(e){showError(e);busy.set("");}
  }
  async function cancelSeparation(){
    const job=separationJob();if(!job)return;
    try{const result=await request("separationCancel",{id:job.id});if(!closed)busy.set(result.message||"正在取消提取…");}catch(e){showError(e);}
  }
  async function rehearse(kind:string,start:number,end:number,countIn:boolean,play:boolean){
    await runAction("正在准备本句练习…",async()=>{
      await request("pause");
      const p={...project(),loopStart:start,loopEnd:end,loopEnabled:true,countIn};
      await request("settings",p);session.set({...session()!,project:p});
      loopStartText.set(start.toFixed(3));loopEndText.set(end.toFixed(3));dirty.set(true);
      const trackResult=await request("track",{kind});
      if(trackResult.project)session.set({...session()!,project:trackResult.project});
      await request("practiceClock",{allow:countIn});
      patchPlayback(await request("seek",{position:start}));follow.set(true);
      if(play){patchPlayback(await request("play"));message.set("已从上次位置继续播放。");}
    });
  }

  const timer = setInterval(async () => {
    if (!session() || polling || closed) return;
    const job=separationJob();
    if(job){
      if(Date.now()-lastSeparationPoll<350)return;
      lastSeparationPoll=Date.now();polling=true;
      try{
        const state=await request("separationStatus",{id:job.id});if(closed)return;
        separationJob.set(state);busy.set(state.message||"正在提取…");
        if(state.phase==="complete"){
          const result=state.session;session.set(result);playback.set({position:0,playing:false,countRemaining:0,track:result.track});
          mode.set(result.project.song?.lines?.length?"sing":"listen");followState.selected.set(-1);followState.wordSelected.set(-1);
          selectedEngine.set(result.project.engine);bpmText.set(String(result.project.bpm));
          loopStartText.set(result.project.loopStart.toFixed(3));loopEndText.set(result.project.loopEnd.toFixed(3));
          undo.set(null);dirty.set(true);separationJob.set(null);busy.set("");
          if(result.warnings?.length)error.set(result.warnings.join("；"));
          message.set(result.draftError?"伴奏和人声已就绪，但草稿保存失败，请手动保存项目。":"伴奏和人声已就绪，可调低人声开始跟练。草稿自动保存在本机，可另存项目长期管理。");
        }else if(state.phase==="failed"||state.phase==="cancelled"){
          separationJob.set(null);busy.set("");if(state.phase==="failed")showError(state.message);else message.set(state.message);
        }
      }catch(e){if(!closed)showError(e);}
      finally{polling=false;}
      return;
    }
    if(busy()||navigationPending>0)return;
    polling = true;
    const epoch=navigationEpoch;
    try {
      const data = await request("status");
      if(epoch!==navigationEpoch||navigationPending>0||closed)return;
      patchPlayback(data);
      if(!draftPolling&&Date.now()-lastDraftAt>5000&&Math.abs(playback().position-lastDraftPosition)>.5){
        draftPolling=true;
        requestQueue=requestQueue.then(async()=>{if(!closed&&!busy())await request("draftCheckpoint");}).catch(e=>{if(!closed){draftStatus.set(`草稿未保存：${String(e)}`);lastDraftAt=Date.now();}}).finally(()=>{draftPolling=false;});
      }
      if (data.error) { showError(data.error); await request("pause"); }
    } catch (e) { if (!closed) showError(e); }
    finally { polling = false; }
  }, 40);
  cleanup(() => { closed = true; clearInterval(timer); stopQuitListener();handleWindowClose=()=>{};RapAudio.stop(); });
  keymap.bind("space", () => { void togglePlayback(); }, { when: "notEditing", overFocused: "pointer" });
  keymap.bind("mod+,",()=>{void openSettings();});
  keymap.bind("mod+o", () => { if(!busy()&&!closePrompt())importOpen.set(true); });
  keymap.bind("mod+s", () => { void save(); });
  keymap.bind("left", () => { if (session()) seek(adjacentBeat(project(), playback().position, -1)); }, { when: "notEditing" });
  keymap.bind("right", () => { if (session()) seek(adjacentBeat(project(), playback().position, 1)); }, { when: "notEditing" });

  return <View testID="workspace" onFileDrop={({ uris }) => {
    if (uris[0]?.startsWith("file:")) {
      const path=filePathFromUri(uris[0]);
      if(!path){showError("无法识别拖入文件的路径");return;}
      if(/\.(lrc|txt)$/i.test(path)&&session())void followAction("importLyrics",{path});
      else void openSource(/\.rapbeat$/i.test(path)?"importPath":"importSongPath", { path });
    }
  }} onLayout={({bounds})=>{const small=bounds.size.width<1330;if(small&&!compact())libraryOpen.set(false);compact.set(small);}} style={{ flex: 1,flexDirection:"row", backgroundColor: c.bg, padding:16, gap:16 }}>
    {!compact()&&libraryOpen()&&<View style={{width:246,flexShrink:0}}><PracticeLibrary entries={recovery} current={activeDraft} busy={()=>!!busy()} select={(id,play)=>{void selectPractice(id,play);}} manage={d=>managing.set(d)} close={()=>libraryOpen.set(false)}/></View>}
    <View style={{flex:1,minWidth:0,gap:18}}>

    <View style={{ ...row, justifyContent: "space-between", gap: 10,flexWrap:"wrap" }}>
      <View style={{ gap: 4, flex: 1 }}>
        <Text style={{ color: c.green, fontSize: 21, fontWeight: "700", letterSpacing: -0.5 }}>SongStep</Text>
        <Text style={caption}>{session() ? `${project().separation||/original\.(mp3|flac)$/i.test(project().source)?project().song?.title||filename(project().source):filename(project().source)}${dirty() ? " · 有未保存的修改" : ""}` : "歌曲拆解与跟唱练习"}</Text>
      </View>
      <Action label={libraryOpen()&&!compact()?"收起列表":"我的练习"} small onPress={()=>libraryOpen.set(!libraryOpen())}/>
      <Action label="设置" small disabled={!!busy()||closePrompt()} onPress={()=>{void openSettings();}}/>
      <Action label="使用说明" small onPress={() => help.set(!help())} />
      <Action label="导入歌曲" primary disabled={!!busy()} onPress={() => importOpen.set(true)} />
      {session() && <Action label="保存项目" disabled={!!busy()} onPress={() => { void save(); }} />}
    </View>
    {!!busy() && <View style={{...row, backgroundColor: c.elevated, padding: 12, borderRadius: 8 }}><Text style={{ color: c.green, fontSize: 13,flex:1 }}>{busy()}{separationJob()?.phase==="separating"||separationJob()?.phase==="downloading"?` · ${Math.round((separationJob()?.progress||0)*100)}%`:""}</Text>{separationJob()&&<Action label="取消提取" small onPress={()=>{void cancelSeparation();}}/>}</View>}
    {!!error() && <View style={{ ...row, backgroundColor: "#402a29", padding: 10, borderRadius: 8 }}>
      <Text style={{ color: c.red, fontSize: 13, flex: 1 }}>{error()}</Text><Action label="关闭提示" small onPress={() => error.set("")} />
    </View>}
    {!!missing() && <View style={{ ...row, backgroundColor: "#3b3426", padding: 12, borderRadius: 8 }}>
      <View style={{ flex: 1, gap: 4 }}><Text style={{ color: c.amber, fontSize: 13 }}>找不到项目中的音频，请重新选择原文件。</Text><Text style={caption}>{missing()}</Text></View>
      <Action label="重新定位音频" disabled={!!busy()} onPress={() => { void openSource("relocate"); }} />
      <Action label="取消定位" small onPress={() => missing.set("")} />
    </View>}
    {session() && <View style={{...row,flexWrap:"wrap"}}>
      <Action label={session()!.referenceWaves?.original?"原曲试听":"音轨试听"} small active={mode()==="listen"} disabled={!!busy()} onPress={()=>{mode.set("listen");if(session()!.referenceWaves?.original&&playback().track!=="original")void followAction("track",{kind:"original"});}}/>
      <Action label="跟唱练习" small active={followMode()} disabled={!!busy()} onPress={()=>mode.set("sing")}/>
      <Action label="节奏练习" small active={mode()==="rhythm"} disabled={!!busy()} onPress={()=>mode.set("rhythm")}/>
      <Text style={{...caption,flex:1}}>{mode()==="listen"?"试听歌曲、提取音轨，准备练习材料":followMode()?"预读歌词，分句循环，调低人声练唱":"跟随拍点练习，试听确认节奏"}</Text>
      <Action label="节奏分析设置" small active={analysisOpen()} disabled={!!busy()} onPress={()=>analysisOpen.set(true)}/>
    </View>}
    {help() ? <Scroll style={{ flex: 1, backgroundColor: c.panel, borderRadius: 14 }}>
      <View style={{ padding: 32, gap: 22 }}>
        <Text style={{ color: c.text, fontSize: 25, fontWeight: "600" }}>拆解一首歌，逐句练习</Text>
        <Text style={{ color: c.text, fontSize: 16 }}>导入歌曲，试听后提取伴奏和人声</Text>
        <Text style={{ color:c.muted,fontSize:14 }}>流行、民谣、说唱等歌曲均可使用。原曲试听用于准备音轨；跟唱练习支持歌词预读、分句循环和伴奏＋人声；节奏练习用于拍点校正和节拍器练习。没有歌词的音乐也可试听、提取音轨和循环。</Text>
        <Text style={{ color: c.text, fontSize: 16 }}>试听后确认小节第一拍</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>在“节奏分析设置”中可选快速分析、小模型或主模型。选择方式并点击“应用并重新分析”可对比结果，替换节拍校正并保留标记、循环和音量。全部在本机处理，模型结果按音频与模型内容缓存。</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>模型结果保存每拍时间和小节第一拍。修改 BPM 会改用固定网格，提前/延后微调保留逐拍间距。“设为小节第一拍”从选中拍开始每四拍编号，恢复自动分析可撤销手动网格调整。模型小节拍数异常时会显示待确认。</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>底部全曲进度显示当前位置与总时长，点击或拖动跳转；拖动时预览，松手定位。输入分:秒后回车或点击“跳转”。跳到循环范围外会退出循环。在时间轴顶部拖选循环范围，拖动 A / B 调整边界。方向键前后移动一拍。</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>添加开口标记后，可点击标记跳转。开启预备拍，先听一个小节数拍声再进入伴奏。每轮预备拍可在循环之间留出准备时间。</Text>
        <Text style={{ color: c.muted, fontSize: 14 }}>{`空格播放或暂停 · ${shortcutHint}。项目保存练习设置与音频路径，原音频移动后可以重新定位。`}</Text>
        <Text style={{color:c.muted,fontSize:14}}>自由速度、渐快渐慢或非 4/4 歌曲的拍线和小节建议需特别确认；跟唱时可隐藏拍线。歌词自动逐字对齐需试听确认，长音和拖腔可能需要手动调整。</Text>
        <Action label="返回练习" onPress={() => help.set(false)} />
      </View>
    </Scroll> : !session() ? <StartupProjects entries={recovery} loading={recentLoading} failed={recentFailed} busy={()=>!!busy()} select={(id,play)=>{void selectPractice(id,play);}} all={()=>libraryOpen.set(true)} importSong={()=>importOpen.set(true)} retry={()=>{void loadLibrary();}}/> : <View style={{ flex: 1, gap: 16 }}>
      {mode()==="listen" ? <ListenPractice separationExpanded={followState.separationExpanded} session={()=>session()!} playback={playback} busy={busy} update={updateSettings} action={followAction} seek={globalSeek} loop={selectLoop} sing={()=>{mode.set("sing");if(!project().song?.lines.length)followState.edit.set(true);}}/> : followMode() ? <FollowPractice state={followState} session={()=>session()!} playback={playback} busy={busy} start={viewStart} span={span} division={division} bars={bars} setBars={n=>bars.set(n)} setDivision={n=>division.set(n)}
        seek={seek} loop={selectLoop} update={updateSettings} action={followAction} rehearse={rehearse} error={showError}/>
      : <View style={{ ...row, flex: 1, alignItems: "stretch", gap: 18 }}>
        <View style={{ flex: 1, gap: 15 }}>
          <View style={{ backgroundColor: c.panel, borderRadius: 14, padding: 16, gap: 10 }}>
            <View style={{ ...row, justifyContent: "space-between" }}>
              <Text style={{ color: c.muted, fontSize: 13 }}>{playback().countRemaining > 0 ? "准备进入伴奏" : barAt(project(), playback().position)}</Text>
              <Text style={{ color: c.muted, fontSize: 13 }}>{project().bpm.toFixed(2)} BPM  ·  4/4</Text>
            </View>
            <View style={{ ...row, justifyContent: "center", gap: 16 }}>
              {[0, 1, 2, 3].map(index => <View style={{ width: 76, height: 76, borderRadius: 16,
                alignItems: "center", justifyContent: "center", borderWidth: 1,
                borderColor: index === 0 ? "#6e815b" : c.line,
                backgroundColor: displayedBeat() === index ? c.green : c.bg }}>
                <Text style={{ fontSize: 40, fontWeight: "600", color: displayedBeat() === index ? "#1c2715" : c.muted }}>{index + 1}</Text>
              </View>)}
            </View>
            <Text style={{ color: nextMarker() && nextMarker()!.time - playback().position < 3 ? c.amber : c.muted, fontSize: 13, textAlign: "center" }}>
              {nextMarker() ? `◆ ${nextMarker()!.label}  ·  ${clock(nextMarker()!.time)}` : "在想开口的位置添加开口标记"}
            </Text>
          </View>
          <View style={{ ...row, justifyContent: "space-between" }}>
            <Text style={caption}>节拍时间轴</Text>
            <View style={row}>
              <Action label="−" small disabled={bars() >= 16} onPress={() => bars.set(Math.min(16, bars() * 2))} />
              <Text style={caption}>{bars()} 小节</Text>
              <Action label="＋" small disabled={bars() <= 1} onPress={() => bars.set(Math.max(1, bars() / 2))} />
              <Action label="跟随播放" small active={follow()} onPress={() => { browse.set(viewStart()); follow.set(!follow()); }} />
            </View>
          </View>
          <Timeline project={project} waveform={() => session()!.analysis.waveform} playback={playback}
            start={viewStart} span={span} division={division} onSeek={seek} onLoop={selectLoop} />
          <View style={{ ...row, justifyContent: "space-between" }}>
            <Text style={caption}>全曲概览</Text><Text style={caption}>上方拖选小节循环 · 下方点击定位</Text>
          </View>
          <Timeline overview project={project} waveform={() => session()!.analysis.waveform} playback={playback}
            start={() => 0} span={() => project().duration} division={division} onSeek={time => { browse.set(clamp(time - span() * 0.22, 0, project().duration)); seek(time); }} onLoop={selectLoop} />
          <View style={{ ...row, justifyContent: "space-between" }}>
            <Action label="← 上一段" small onPress={() => { browse.set(Math.max(0, viewStart() - span() / 2)); follow.set(false); }} />
            <Text style={caption}>细分</Text>
            {[1, 2, 4].map(value => <Action label={value === 1 ? "每拍" : value === 2 ? "半拍" : "四分之一拍"} small active={division() === value} onPress={() => division.set(value)} />)}
            <Action label="下一段 →" small onPress={() => { browse.set(Math.min(project().duration - span(), viewStart() + span() / 2)); follow.set(false); }} />
          </View>
        </View>
        <Scroll testID="practice-sidebar" style={{ width: 270, backgroundColor: c.panel, borderRadius: 14 }}>
          <View style={{ padding: 18, gap: 14 }}>
            <View style={{ ...row, justifyContent: "space-between" }}><Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>练习设置</Text><Action label="校正节拍" small active={calibration()} onPress={() => calibration.set(!calibration())} /></View>
            <Text style={caption}>{`${engineLabel(project().engine||"fast")} · ${project().grid?"逐拍时间":"固定网格"}`}</Text>
            <Text style={caption}>{project().grid ? "模型逐拍结果 · 请试听确认" : session()!.analysis.confidence < 0.3 ? "分析线索较少 · 建议手动校正" : "已生成节拍建议 · 请试听确认"}</Text>
            {calibration() && <View style={{ gap: 10, paddingBottom: 14, borderBottomWidth: 1, borderColor: c.line }}>
              <Text style={caption}>{project().grid ? "速度摘要 · 修改后使用固定网格" : "速度 BPM"}</Text>
              <View style={row}><Input testID="bpm" value={bpmText()} onChange={({ value }) => bpmText.set(value)} onSubmit={() => applyBpm()} style={{ ...field, flex: 1 }} /><Action label="应用" small onPress={() => applyBpm()} /></View>
              <View style={row}><Action label="÷2" small onPress={() => updateSettings(p => ({ bpm: p.bpm / 2 }), true)} /><Action label="×2" small onPress={() => updateSettings(p => ({ bpm: p.bpm * 2 }), true)} /><Text style={caption}>原速播放</Text></View>
              <Text style={caption}>第一拍位置 {clock(project().offset)}</Text>
              <View style={row}><Action label="提前 10ms" small onPress={() => updateSettings(p => ({ offset: Math.max(0, p.offset - 0.01) }), true)} /><Action label="延后 10ms" small onPress={() => updateSettings(p => ({ offset: Math.min(p.duration, p.offset + 0.01) }), true)} /></View>
              <View style={row}><Action label="前移一拍" small onPress={() => updateSettings(p => ({ offset: Math.max(0, p.offset - 60 / p.bpm) }), true)} /><Action label="后移一拍" small onPress={() => updateSettings(p => ({ offset: Math.min(p.duration, p.offset + 60 / p.bpm) }), true)} /></View>
              <Action label="当前位置设为小节第一拍" small onPress={() => updateSettings(p => anchorDownbeat(p, playback().position), true)} />
              <Action label="撤销上次校正" small disabled={!undo()} onPress={() => { const old = undo(); if (old) { updateSettings({ bpm: old.bpm, offset: old.offset, grid: old.grid }); bpmText.set(String(old.bpm)); undo.set(null); } }} />
              <Action label="恢复自动分析" small onPress={() => { const d = project().detection;
                const a = d || session()!.analysis;
                bpmText.set(String(a.bpm)); updateSettings({ bpm: a.bpm, offset: a.offset, grid: d?.grid || null }, true); }} />
            </View>}
            <Toggle label="片段循环" checked={project().loopEnabled} onPress={() => updateSettings(p => ({ loopEnabled: !p.loopEnabled }))} />
            <Text style={caption}>A / B 位置（秒）</Text>
            <View style={row}>
              <Input testID="loop-start" value={loopStartText()} onChange={({ value }) => loopStartText.set(value)} style={{ ...field, flex: 1 }} />
              <Text style={caption}>—</Text><Input testID="loop-end" value={loopEndText()} onChange={({ value }) => loopEndText.set(value)} style={{ ...field, flex: 1 }} />
            </View>
            <Action label="应用循环范围" small onPress={() => {
              const start = Number(loopStartText()), end = Number(loopEndText());
              if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > project().duration || end - start < 0.01) error.set("请输入歌曲范围内的起点和终点，终点应晚于起点。");
              else selectLoop(start, end);
            }} />
            <View style={row}><Action label="当前位置为 A" small onPress={() => selectLoop(snap(project(), playback().position, 0.25), project().loopEnd)} /><Action label="当前位置为 B" small onPress={() => selectLoop(project().loopStart, snap(project(), playback().position, 0.25))} /></View>
            <View style={{ height: 1, backgroundColor: c.line }} />
            <Toggle label="播放前预备一小节" checked={project().countIn} onPress={() => updateSettings(p => ({ countIn: !p.countIn }))} />
            <Toggle label="每轮循环加入预备拍" checked={project().countEachLoop} onPress={() => updateSettings(p => ({ countEachLoop: !p.countEachLoop }))} />
            <Toggle label="节拍器" checked={project().metronome} onPress={() => updateSettings(p => ({ metronome: !p.metronome }))} />
            <Text style={caption}>节拍器音量 {Math.round(project().clickVolume * 100)}%</Text>
            <View style={row}><Action label="点击声 −" small onPress={() => updateSettings(p => ({ clickVolume: Math.max(0, p.clickVolume - 0.1) }))} /><Action label="点击声 ＋" small onPress={() => updateSettings(p => ({ clickVolume: Math.min(1, p.clickVolume + 0.1) }))} /></View>
            <View style={{ height: 1, backgroundColor: c.line }} />
            <Text style={{ color: c.text, fontSize: 14, fontWeight: "600" }}>开口标记</Text>
            <Input testID="marker-label" value={markerText()} maxLength={80} onChange={({ value }) => markerText.set(value)} placeholder="开口 / 第一句 / 换气" style={field} />
            <Action label="在当前位置添加标记" small onPress={addMarker} />
            {project().markers.map((marker, index) => <View style={{ ...row, alignItems: "center" }}>
              <View role="button" onPress={() => seek(marker.time)} style={{ flex: 1, gap: 3, paddingVertical: 6 }}><Text style={{ color: c.amber, fontSize: 13 }}>{marker.label}</Text><Text style={caption}>{clock(marker.time)} · {barAt(project(), marker.time)}</Text></View>
              <Action label={`删除 ${index + 1}`} small onPress={() => updateSettings(p => ({ markers: p.markers.filter(m => m !== marker) }))} />
            </View>)}
          </View>
        </Scroll>
      </View>}
      <View style={{ backgroundColor: c.panel, borderRadius: 12, paddingHorizontal: 14,paddingVertical:10,gap:6 }}>
       <ProgressBar project={project} position={()=>playback().position} disabled={()=>!!busy()} onSeek={globalSeek}/>
       <View style={{...row,gap:12,flexWrap:"wrap"}}>
        <Action label={playback().playing ? "暂停" : "播放"} primary disabled={!!busy()} onPress={() => { void togglePlayback(); }} />
        <Action label="回到开头" small disabled={!!busy()} onPress={() => globalSeek(0)} />
        <JumpToTime duration={()=>project().duration} disabled={()=>!!busy()} onSeek={globalSeek} onError={showError}/>
        <Text style={{...caption,flex:1}}>{playback().countRemaining > 0 ? `预备拍 · ${Math.ceil(playback().countRemaining * project().bpm / 60)} 拍后进入` : "空格播放 / 暂停"}</Text>
        <Action label="循环" small active={project().loopEnabled} onPress={() => updateSettings(p => ({ loopEnabled: !p.loopEnabled }))} />
        <Action label="节拍器" small active={project().metronome} onPress={() => updateSettings(p => ({ metronome: !p.metronome }))} />
        <View style={row}>
         <Text style={{...caption,width:82}}>总音量 {Math.round(project().volume * 100)}%</Text>
         <Slider testID="master-volume" accessibilityLabel="总音量" min={0} max={100} step={1} value={Math.round(project().volume * 100)} disabled={!!busy()}
          style={{width:110}} trackStyle={{height:30,justifyContent:"center"}}
          indicatorStyle={{height:4,borderRadius:2,backgroundColor:c.line}} rangeStyle={{backgroundColor:c.green,borderRadius:2}} thumbStyle={{width:14,height:14,borderRadius:7,backgroundColor:c.green}}
          onChange={({value})=>updateSettings({volume:clamp(Number(value)/100,0,1)})}/>
         <Action label="音量 −" small onPress={() => updateSettings(p => ({ volume: Math.max(0, p.volume - 0.1) }))} />
         <Action label="音量 ＋" small onPress={() => updateSettings(p => ({ volume: Math.min(1, p.volume + 0.1) }))} />
        </View>
       </View>
      </View>
    </View>}
    <View style={{ ...row, justifyContent: "space-between" }}>
      <Text style={{ ...caption, flex: 1 }}>{message() || "音频与练习数据保留在本机"}</Text>
      {session()&&<Text style={{...caption,fontSize:11}}>{draftStatus()}</Text>}
      <Text style={{ ...caption, fontSize: 11 }}>{mode()==="rhythm"&&session()?"4/4 网格 · 原速练习":"本机处理 · 原速练习"}</Text>
    </View>
    </View>
    {compact()&&libraryOpen()&&<Dialog accessibilityLabel="我的练习列表" animation="none" onCancel={()=>libraryOpen.set(false)} backdropStyle={{backgroundColor:"#00000088"}} style={{width:"100%",height:"100%",justifyContent:"center",alignItems:"flex-start",padding:16}}><View style={{width:246,height:"95%"}}><PracticeLibrary entries={recovery} current={activeDraft} busy={()=>!!busy()} select={(id,play)=>{void selectPractice(id,play);}} manage={d=>{managing.set(d);libraryOpen.set(false);}} close={()=>libraryOpen.set(false)}/></View></Dialog>}
    {importOpen()&&<Dialog accessibilityLabel="导入歌曲" animation="none" onCancel={()=>importOpen.set(false)} closeOnEscape closeOnBackdropPress backdropStyle={{backgroundColor:"#00000088"}} style={{width:"100%",height:"100%",justifyContent:"center",alignItems:"center"}}>
      <View testID="import-dialog" style={{width:470,maxWidth:"95%",backgroundColor:c.panel,borderRadius:14,padding:24,gap:14}}>
        <Text style={{color:c.text,fontSize:23,fontWeight:"600"}}>导入歌曲</Text>
        <Text style={caption}>选择完整原曲，或使用已准备好的伴奏和练习项目。</Text>
        <Action testID="import-original" label="选择原曲音频" primary disabled={!!busy()} onPress={()=>{importOpen.set(false);void openSource("openSong");}}/>
        <Action testID="import-backing" label="选择伴奏音频" disabled={!!busy()} onPress={()=>{importOpen.set(false);void openSource("openAudio");}}/>
        <Action testID="import-project" label="打开项目文件" disabled={!!busy()} onPress={()=>{importOpen.set(false);void openSource("openProject");}}/>
        <Text style={caption}>MP3 / WAV / FLAC / NCM · 兼容已有 .rapbeat 项目</Text>
        <Action label="取消导入" small onPress={()=>importOpen.set(false)}/>
      </View>
    </Dialog>}
    {analysisOpen()&&<Dialog accessibilityLabel="节奏分析设置" animation="none" onCancel={()=>analysisOpen.set(false)} closeOnEscape closeOnBackdropPress backdropStyle={{backgroundColor:"#00000088"}} style={{width:"100%",height:"100%",justifyContent:"center",alignItems:"center"}}>
      <View style={{width:580,maxWidth:"95%",backgroundColor:c.panel,borderRadius:14,padding:24,gap:14}}>
        <Text style={{color:c.text,fontSize:23,fontWeight:"600"}}>节奏分析设置</Text>
        {engines.map(engine=><View style={{gap:5}}><Action label={engine.label} small active={selectedEngine()===engine.id} disabled={!!busy()} onPress={()=>selectedEngine.set(engine.id)}/><Text style={caption}>{engine.detail}</Text></View>)}
        {session()&&<Text style={caption}>{`当前节拍：${engineLabel(project().engine||"fast")} · ${project().grid?"逐拍时间":"固定网格"}`}</Text>}
        <Text style={caption}>重新分析会更新拍点和手动节奏校正，保留歌词、标记、循环和音量。自由速度及非 4/4 歌曲请试听确认。</Text>
        <View style={{...row,justifyContent:"flex-end"}}>
          <Action label="关闭分析设置" small onPress={()=>analysisOpen.set(false)}/>
          <Action label="应用并重新分析" primary disabled={!!busy()||!session()} onPress={()=>{analysisOpen.set(false);void reanalyze();}}/>
        </View>
      </View>
    </Dialog>}
    {appSettings()&&<SettingsDialog initial={appSettings()!} request={request} close={()=>appSettings.set(null)} saved={()=>{appSettings.set(null);message.set("设置已保存。");}}/>}
    {managing()&&<PracticeManager entry={managing()!} current={activeDraft} busy={()=>!!busy()} action={(route,body)=>{void managePractice(route,body);}} close={()=>{if(!busy())managing.set(null);}}/>}
    {closePrompt()&&<CloseProtection processing={()=>!!busy()} separating={()=>!!separationJob()} working={closeWorking} draftStatus={draftStatus} save={()=>{void saveAndClose();}} keep={()=>{void keepDraftClose();}} cancel={cancelClose}/>}
  </View>;
}

RapAudio.packageSmoke();

mount(() => {
  // Closing the only practice window ends the app, so launching it again
  // creates a fresh recovery screen instead of leaving a hidden Mac process.
  Application.setQuitMode("lastWindowClosed");
  return <Window id="main" title="SongStep" closeOnPress={false} onClosePress={()=>handleWindowClose()} onOpenChange={({ open }) => { if (!open) RapAudio.stop(); }} defaultSize={{ width: 1360, height: 1080 }} minSize={{ width: 1100, height: 940 }}>{App}</Window>;
});
