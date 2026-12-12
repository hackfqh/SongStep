import { Canvas, PanResponder, signal, View, type CanvasRenderingContext2D } from "nsh";
import { beatAt, timeAtBeat, beatNumber, upperBound, clamp, clock, colors as c, snap, type Playback, type Project } from "./model";
import { subdivisionLabel } from "./subdivision";

interface TimelineProps {
  project: () => Project;
  waveform: () => [number, number][];
  playback: () => Playback;
  start: () => number;
  span: () => number;
  division: () => number;
  overview?: boolean;
  accessibilityLabel?: string;
  showBeats?: () => boolean;
  height?: number;
  waveOffset?: () => number;
  onSeek: (time: number) => void;
  onLoop: (start: number, end: number) => void;
}

function line(cx: CanvasRenderingContext2D, x: number, y: number, x2: number, y2: number, color: string, width = 1) {
  cx.strokeStyle = color;
  cx.lineWidth = width;
  cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x2, y2); cx.stroke();
}

export function Timeline(props: TimelineProps) {
  const width = signal(800);
  const preview = signal<[number, number] | null>(null);
  const gestureView = signal<{ start: number; span: number } | null>(null);
  let downX = 0;
  let downTime = 0;
  let dragMode = "";
  let moved = false;
  const timeAt = (x: number) => clamp((gestureView()?.start ?? props.start()) + x / width() * (gestureView()?.span ?? props.span()), 0, props.project().duration);
  const updateDrag = (x: number) => {
    const p = props.project();
    moved = moved || Math.abs(x - downX) > 4;
    const time = snap(p, timeAt(x), 0.25);
    if (dragMode === "start") preview.set([Math.min(time, p.loopEnd - 0.01), p.loopEnd]);
    else if (dragMode === "end") preview.set([p.loopStart, Math.max(p.loopStart + 0.01, time)]);
    else if (dragMode === "select") preview.set([Math.min(downTime, time), Math.max(downTime, time)]);
  };
  const finish = () => {
    if (!dragMode) return;
    const range = preview();
    if (moved && range && range[1] - range[0] >= 0.01) props.onLoop(range[0], range[1]);
    else props.onSeek(timeAt(downX));
    dragMode = "";
    preview.set(null);
    gestureView.set(null);
  };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: e => {
      gestureView.set({ start: props.start(), span: props.span() });
      downX = e.locationX;
      downTime = snap(props.project(), timeAt(downX), 0.25);
      moved = false;
      const p = props.project();
      const startX = (p.loopStart - props.start()) / props.span() * width();
      const endX = (p.loopEnd - props.start()) / props.span() * width();
      if (props.overview || e.locationY >= 48) dragMode = "seek";
      else if (Math.abs(downX - startX) < 10) dragMode = "start";
      else if (Math.abs(downX - endX) < 10) dragMode = "end";
      else dragMode = "select";
    },
    onPanResponderMove: (_, g) => updateDrag(downX + g.dx),
    onPanResponderRelease: (_, g) => { updateDrag(downX + g.dx); finish(); },
    onPanResponderTerminate: () => { dragMode = ""; preview.set(null); gestureView.set(null); },
    onPanResponderTerminationRequest: () => false,
  });
  return <View
    testID={props.overview ? "overview" : "timeline"}
    accessibilityLabel={props.accessibilityLabel||(props.overview ? "全曲概览，点击跳转" : "节拍时间轴，上方拖选循环，下方点击定位")}
    style={{ width: "100%", height: props.height ?? (props.overview ? 66 : 240), backgroundColor: c.bg, borderRadius: 10 }}
    onLayout={({ bounds }) => width.set(bounds.size.width)}
    {...pan.panHandlers}
  >
    {!props.overview && <View testID="loop-ruler" style={{ pointerEvents: "none", position: "absolute", top: 0, left: 0, width: "100%", height: 48 }} />}
    <Canvas style={{ pointerEvents: "none", width: "100%", height: "100%" }}
    draw={(cx, size) => {
      const p = props.project();
      const state = props.playback();
      const start = gestureView()?.start ?? props.start();
      const span = gestureView()?.span ?? props.span();
      const overview = !!props.overview;
      const w = size.width, h = size.height;
      const xAt = (time: number) => (time - start) / span * w;
      const range = preview() || [p.loopStart, p.loopEnd];
      cx.fillStyle = c.bg; cx.fillRect(0, 0, w, h);
      if (p.loopEnabled || preview()) {
        cx.fillStyle = "#263927";
        cx.fillRect(xAt(range[0]), 0, (range[1] - range[0]) / span * w, h);
      }
      const wave = props.waveform();
      const mid = overview ? h / 2 : h * 0.59;
      const amplitude = overview ? h * 0.4 : h * 0.27;
      for (let x = 0; x < w; x += overview ? 2 : 1.5) {
        const a = clamp(Math.floor((start + x / w * span + (props.waveOffset?.() || 0)) / p.duration * wave.length), 0, wave.length - 1);
        const b = clamp(Math.ceil((start + (x + 2) / w * span + (props.waveOffset?.() || 0)) / p.duration * wave.length), a + 1, wave.length);
        let low = 0, high = 0;
        for (let i = a; i < b; i++) { low = Math.min(low, wave[i]?.[0] || 0); high = Math.max(high, wave[i]?.[1] || 0); }
        line(cx, x, mid - high * amplitude, x, mid - low * amplitude, xAt(state.position) > x ? "#9fca80" : "#536b63", overview ? 1 : 1.2);
      }
      if (!overview) {
        if(props.showBeats?.()!==false){
        const first = Math.floor(beatAt(p, start) * props.division());
        for (let index = first; ; index++) {
          const time = timeAtBeat(p, index / props.division());
          const x = xAt(time);
          if (x > w) break;
          if (x < 0 || time < 0) continue;
          if (p.grid && (time < p.grid.beats[0] - 0.001 || time > p.grid.beats[p.grid.beats.length - 1] + 0.001)) continue;
          const beatIndex = index / props.division();
          const wholeBeat = Math.abs(beatIndex - Math.round(beatIndex)) < 0.001;
          const halfBeat = !wholeBeat && Number.isInteger(beatIndex * 2);
          const downbeat = wholeBeat && (p.grid
            ? p.grid.downbeats.includes(p.grid.beats[Math.round(beatIndex)])
            : Math.round(beatIndex) % 4 === 0);
          const number = beatNumber(p, time + 0.000001);
          line(cx, x, downbeat ? 0 : wholeBeat ? 40 : halfBeat ? 60 : 80, x, h,
            downbeat ? "#61715b" : wholeBeat ? "#485b53" : halfBeat ? "#384940" : "#2c3933", downbeat ? 1.5 : 1);
          cx.font = downbeat ? "12px sans-serif" : "11px sans-serif";
          cx.fillStyle = downbeat ? c.green : c.muted;
          if (downbeat) cx.fillText(p.grid ? `${upperBound(p.grid.downbeats, time + 0.000001)}` : beatIndex < 0 ? "前奏" : `${Math.round(beatIndex) / 4 + 1}`, x + 6, 22);
          if (wholeBeat && number >= 0) {
            cx.fillStyle = downbeat ? c.green : c.text;
            cx.fillText(`${number + 1}`, x + 5, h - 12);
          }
          else {
            const label = subdivisionLabel(beatIndex, props.division());
            const labelSpacing = xAt(timeAtBeat(p, beatIndex + (halfBeat ? 0.5 : 0.25))) - x;
            if (label && labelSpacing >= 16) cx.fillText(label, x + 3, h - 12);
          }
        }
        }
        cx.font = "11px sans-serif";
        for (const lyric of p.song?.lines || []) {
          if(lyric.end<start||lyric.start>start+span)continue;
          const x=xAt(lyric.start),end=xAt(lyric.end);
          cx.fillStyle=state.position>=lyric.start&&state.position<lyric.end?"#34452c":"#1b2823";
          cx.fillRect(Math.max(0,x),h-59,Math.min(w,end)-Math.max(0,x),19);
          line(cx,x,80,x,h-40,c.amber);
          cx.fillStyle=lyric.confirmed?c.green:c.amber;
          if(lyric.words?.length){
            for(const [i,word] of lyric.words.entries()){
              const wx=xAt(word.start),next=xAt(lyric.words[i+1]?.start??lyric.end);if(wx<0||wx>w)continue;
              cx.fillStyle=state.position>=word.start&&state.position<word.end?c.green:word.score<.25?c.amber:c.muted;
              cx.fillRect(wx,h-61,1,22);
              if(next-wx>=18)cx.fillText(word.text,wx+3,h-45,Math.max(0,next-wx-4));
            }
          }else cx.fillText(lyric.text,Math.max(0,x)+4,h-45,Math.max(0,Math.min(w,end)-Math.max(0,x)-8));
        }
        for (const marker of p.markers) {
          const x = xAt(marker.time);
          if (x < -100 || x > w) continue;
          line(cx, x, 52, x, h - 30, c.amber);
          cx.fillStyle = Math.abs(marker.time - state.position) < 1.5 ? c.amber : "#b29e7c";
          cx.fillText(`◆ ${marker.label}`, x + 6, 67, 120);
        }
        if (p.loopEnabled || preview()) {
          line(cx, xAt(range[0]), 0, xAt(range[0]), 48, c.green, 4);
          line(cx, xAt(range[1]), 0, xAt(range[1]), 48, c.green, 4);
          cx.fillStyle = c.green; cx.font = "11px sans-serif";
          cx.fillText("A", xAt(range[0]) + 5, 42); cx.fillText("B", xAt(range[1]) - 14, 42);
        }
      }
      const pointer = xAt(state.position);
      line(cx, pointer, 0, pointer, h, c.green, 2);
      if (!overview) {
        cx.fillStyle = c.green;
        cx.beginPath(); cx.moveTo(pointer - 5, 0); cx.lineTo(pointer + 5, 0); cx.lineTo(pointer, 7); cx.fill();
        cx.font = "11px monospace";
        cx.fillStyle = c.muted; cx.fillText(clock(start), 8, h - 34);
      }
    }}
    />
  </View>;
}
