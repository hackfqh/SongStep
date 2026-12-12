import { expect, test } from "nsh/test";
import { adjacentBeat, beatAt, beatNumber, barAt, snap, timeAtBeat, calibrate, type Project } from "./model";

const p = { duration: 5, bpm: 120, offset: 0.2, engine: "small",
  grid: { beats: [0.2, 0.7, 1.23, 1.72, 2.25, 2.76, 3.25, 3.75, 4.25], downbeats: [0.2, 2.25, 4.25] } } as Project;

test("model grid interpolates actual beat times and numbers downbeats", () => {
  expect(beatAt(p, 1.23)).toBe(2);
  expect(adjacentBeat(p, 0.7, 1)).toBe(1.23);
  expect(adjacentBeat(p, 1.23, -1)).toBe(0.7);
  expect(timeAtBeat(p, 2.5)).toBe(1.475);
  expect(snap(p, 1.48, 2)).toBe(1.475);
  expect(snap(p, 2.4, 0.25)).toBe(2.25);
  expect(beatNumber(p, 2.26)).toBe(0);
  expect(barAt(p, 2.26)).toBe("第 2 小节");
});

test("manual BPM chooses uniform grid, offset nudge preserves detected timing", () => {
  const nudge = calibrate(p, { offset: 0.21 });
  expect(nudge.grid!.beats[2]).toBe(1.24);
  expect(nudge.grid!.downbeats[0]).toBe(0.21);
  expect(calibrate(p, { bpm: 100 }).grid).toBe(null);
});

test("non-four-beat model bars are visibly marked for confirmation", () => {
  const irregular = { ...p, grid: { ...p.grid!, downbeats: [0.2, 1.72, 4.25] } };
  expect(barAt(irregular, 0.8)).toBe("第 1 小节 · 拍数待确认");
});
