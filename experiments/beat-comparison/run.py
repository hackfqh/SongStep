"""Reproducible local comparison. No annotated ground truth is assumed."""
import argparse
import bisect
import csv
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "analysis"))
import worker


def agreement(a, b, tolerance=0.07):
    # One-to-one event matching, diagnostic agreement only (not accuracy).
    i = j = hits = 0
    while i < len(a) and j < len(b):
        if abs(a[i] - b[j]) <= tolerance:
            hits += 1; i += 1; j += 1
        elif a[i] < b[j]: i += 1
        else: j += 1
    return 2 * hits / (len(a) + len(b)) if a or b else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    paths = sorted(args.directory.glob("*.wav"))
    output = ROOT / "experiments/beat-comparison/results"
    output.mkdir(exist_ok=True)
    for engine in ("fast", "small", "full"):
        for number, path in enumerate(paths):
            target = output / f"{number+1:02}-{engine}.json"
            if target.exists() and "error" not in json.loads(target.read_text()): continue
            started = time.perf_counter()
            print(f"[{engine}] {number+1}/{len(paths)} {path.name}", flush=True)
            try:
                if engine == "fast":
                    run = subprocess.run([str(ROOT / ".nsh/cargo-target/debug/analyze-fast"), str(path)], capture_output=True, text=True, check=True)
                    result = json.loads(run.stdout)
                    period = 60 / result["bpm"]
                    result["beats"] = [result["offset"] + i * period for i in range(int((result["duration"] - result["offset"]) / period) + 1)]
                    result["downbeats"] = result["beats"][::4]
                    result["intervalMad"] = 0.0
                else:
                    result = worker.infer(path, engine, ROOT / ".tools/beat-models", ROOT / ".tools/beat-cache")
                result["wallSeconds"] = time.perf_counter() - started
                result["file"] = path.name
            except Exception as exc:
                result = {"file": path.name, "engine": engine, "error": str(exc)}
            target.write_text(json.dumps(result, ensure_ascii=False, indent=2))
            print(f"  {result.get('bpm', '?')} BPM, {time.perf_counter()-started:.2f}s {result.get('error', '')}", flush=True)
    rows = []
    for number, path in enumerate(paths):
        group = {engine: json.loads((output / f"{number+1:02}-{engine}.json").read_text()) for engine in ("fast", "small", "full")}
        for engine, value in group.items():
            if engine != "fast" and "beats" in value:
                value.update(worker.summarize(value["beats"], value["downbeats"], value["duration"]))
                (output / f"{number+1:02}-{engine}.json").write_text(json.dumps(value, ensure_ascii=False, indent=2))
            rows.append({"file": path.name, "engine": engine, "bpm": value.get("bpm"), "wallSeconds": round(value.get("wallSeconds", 0), 3),
                         "beats": len(value.get("beats", [])), "downbeats": len(value.get("downbeats", [])), "offset": value.get("offset"),
                         "intervalMad": value.get("intervalMad"), "error": value.get("error", "")})
    with (output.parent / "summary.csv").open("w") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys()); writer.writeheader(); writer.writerows(rows)
    lines = ["# 真实伴奏三引擎实验", "", "七首完整 WAV，本机 CPU，Beat This! 1.1.0 / PyTorch 2.8.0，4 个推理线程。未提供人工拍点真值，以下为耗时和输出差异，不能当作识别正确率。", "",
             "| 伴奏 | 快速 BPM / 秒 | 小模型 BPM / 秒 | 主模型 BPM / 秒 | 小/主拍点一致性（±70ms） |", "|---|---:|---:|---:|---:|"]
    for number, path in enumerate(paths):
        group = [json.loads((output / f"{number+1:02}-{engine}.json").read_text()) for engine in ("fast", "small", "full")]
        cells = [f"{v['bpm']:.2f} / {v['wallSeconds']:.2f}" if "bpm" in v else "失败" for v in group]
        score = agreement(group[1].get("beats", []), group[2].get("beats", []))
        lines.append(f"| {path.stem} | {' | '.join(cells)} | {score:.1%} |" if score is not None else f"| {path.stem} | {' | '.join(cells)} | — |")
    lines += ["", "| 伴奏 | 小模型第一拍数 | 主模型第一拍数 | 主模型相邻小节间隔为四拍的比例 |", "|---|---:|---:|---:|"]
    for number, path in enumerate(paths):
        small = json.loads((output / f"{number+1:02}-small.json").read_text())
        full = json.loads((output / f"{number+1:02}-full.json").read_text())
        if "beats" not in small or "beats" not in full: continue
        indices = [bisect.bisect_left(full["beats"], t) for t in full["downbeats"]]
        gaps = [b-a for a,b in zip(indices, indices[1:])]
        four = sum(g == 4 for g in gaps) / max(1, len(gaps))
        lines.append(f"| {path.stem} | {len(small['downbeats'])} | {len(full['downbeats'])} | {four:.1%} |")
    lines += ["", "四拍比例仅描述模型输出结构，包含前奏、尾奏和漏拍等影响，也不能当作正确率。明显异常的小节需要在软件里试听校正。", "", "模型 BPM 使用 16 拍滑动平均间隔的中位数，减少 20 毫秒输出时间格对速度摘要的影响；逐拍位置不变。时间包含音频读取、特征计算、模型加载及推理。Python/PyTorch 首次导入主要落在第一次模型请求，系统文件缓存与运行顺序也影响耗时。模型结果缓存命中另测。快速算法的拍间距为零变化是固定网格的定义，不代表它更准确。",
              "", "原始 JSON 保存逐拍、小节第一拍、起点、模型与音频内容哈希和计时。后续应试听开头/中间/结尾，或人工标注片段后计算 beat/downbeat F1、连续性指标与误差。双模型一致也可能共同出错。"]
    bundle_check = output.parent / "BUNDLE_CHECK.json"
    if bundle_check.exists():
        lines += ["", "## 应用包独立运行验证", "", "在 `/private/tmp` 工作目录调用 `.app` 内的 Python、依赖和权重分析《On The Way》，未使用项目虚拟环境。", "", "| 方式 | 缓存 | 完整子进程耗时 |", "|---|---|---:|"]
        for value in json.loads(bundle_check.read_text()):
            lines.append(f"| {value['engine']} | {value['cached']} | {value['processSeconds']:.3f} 秒 |")
        lines += ["", "此处包含每次子进程启动及框架导入。首次运行、操作系统缓存和同时编译造成的资源竞争会影响耗时，所以不能用该表判断小模型一定更慢。缓存命中不加载 PyTorch。"]
    (output.parent / "REPORT.md").write_text("\n".join(lines) + "\n")

if __name__ == "__main__": main()
