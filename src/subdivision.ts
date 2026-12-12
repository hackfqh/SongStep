/** Counting syllable between whole beats; whole-beat numbers are drawn separately. */
export function subdivisionLabel(beat: number, division: number): string {
  if (beat < 0 || Number.isInteger(beat) || division === 1) return "";
  const quarter = Math.round((beat - Math.floor(beat)) * 4);
  return division === 4 ? ["", "e", "&", "a"][quarter] || "" : "&";
}
