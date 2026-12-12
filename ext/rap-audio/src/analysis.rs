use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct Analysis {
    pub bpm: f64,
    pub offset: f64,
    pub confidence: f64,
    pub waveform: Vec<[f32; 2]>,
}

/// Analyze a mono signal on a 200 Hz onset envelope. Tempo and downbeat are
/// suggestions: harmonic ambiguity and syncopation require listening/calibration.
pub fn analyze(mono: &[f32], sample_rate: u32) -> Analysis {
    let chunk = mono.len().div_ceil(6000).max(1);
    let waveform = mono
        .chunks(chunk)
        .map(|s| {
            s.iter()
                .fold([0.0_f32, 0.0_f32], |[lo, hi], &v| [lo.min(v), hi.max(v)])
        })
        .collect();
    let mut result = Analysis {
        bpm: 90.0,
        offset: 0.0,
        confidence: 0.0,
        waveform,
    };
    let hop = (sample_rate / 200).max(1) as usize;
    let envelope_rate = sample_rate as f64 / hop as f64;
    let energy: Vec<f64> = mono
        .chunks(hop)
        .map(|s| (s.iter().map(|x| (*x as f64).powi(2)).sum::<f64>() / s.len() as f64).sqrt())
        .collect();
    if energy.len() < (envelope_rate * 3.0) as usize {
        return result;
    }
    let mut previous = 0.0;
    let mut onset: Vec<f64> = energy
        .iter()
        .map(|&e| {
            let value = (e - previous).max(0.0);
            previous = e;
            value
        })
        .collect();
    let peak = onset.iter().copied().fold(0.0_f64, f64::max);
    if peak < 0.0001 {
        return result;
    }
    // Remove the low-level continuous bed so attacks dominate the periodicity.
    for value in &mut onset {
        *value = (*value - peak * 0.04).max(0.0);
    }
    let energy_sum = onset.iter().map(|v| v * v).sum::<f64>();
    let min_lag = (envelope_rate * 60.0 / 180.0).floor() as usize;
    let max_lag = ((envelope_rate * 60.0 / 60.0) as usize).min(onset.len() / 3);
    if max_lag <= min_lag || energy_sum < 1e-9 {
        return result;
    }
    let correlation = |lag: usize| -> f64 {
        let mut sum = 0.0;
        // ± one envelope sample accommodates fractional beat periods.
        for i in lag + 1..onset.len() {
            sum += onset[i]
                * onset[i - lag - 1]
                    .max(onset[i - lag])
                    .max(onset[i - lag + 1]);
        }
        sum / energy_sum
    };
    let mut best_lag = min_lag;
    let mut best_score = 0.0;
    for lag in min_lag..=max_lag {
        let score = correlation(lag) + 0.45 * correlation(lag * 2) + 0.2 * correlation(lag * 3);
        if score > best_score {
            best_score = score;
            best_lag = lag;
        }
    }
    if best_score < 0.08 {
        return result;
    }
    // A stronger alternating accent can favor half tempo. Prefer the faster
    // candidate only when attacks also repeat consistently on its beats.
    let half = best_lag / 2;
    if half >= min_lag && correlation(half) > correlation(best_lag) * 0.7 {
        best_lag = half;
    }
    // Refine both tempo and phase with a fractional comb over the whole clip.
    let coarse_bpm = 60.0 * envelope_rate / best_lag as f64;
    let mut best_fit = 0.0;
    let mut best_phase = 0.0;
    let mut best_period = best_lag as f64;
    for step in -30..=30 {
        let bpm = coarse_bpm + step as f64 * 0.05;
        let period = 60.0 * envelope_rate / bpm;
        for phase in 0..period.ceil() as usize {
            let mut sum = 0.0;
            let mut p = phase as f64;
            while (p as usize) < onset.len() {
                let i = p.round() as usize;
                let lo = i.saturating_sub(1);
                let hi = (i + 2).min(onset.len());
                if lo < hi {
                    sum += onset[lo..hi].iter().copied().fold(0.0_f64, f64::max);
                }
                p += period;
            }
            // Compare average per beat, so candidate periods are comparable.
            sum *= period / onset.len() as f64;
            if sum > best_fit {
                best_fit = sum;
                best_phase = phase as f64;
                best_period = period;
            }
        }
    }
    // Choose the strongest phase in a four-beat cycle as suggested downbeat.
    let mut phase_scores = [0.0; 4];
    for (beat, score) in phase_scores.iter_mut().enumerate() {
        let mut p = best_phase + beat as f64 * best_period;
        while (p as usize) < onset.len() {
            let i = p.round() as usize;
            let lo = i.saturating_sub(1);
            let hi = (i + 2).min(onset.len());
            if lo < hi {
                *score += onset[lo..hi].iter().copied().fold(0.0_f64, f64::max);
            }
            p += 4.0 * best_period;
        }
    }
    let phase = (0..4)
        .max_by(|&a, &b| phase_scores[a].total_cmp(&phase_scores[b]))
        .unwrap_or(0);
    result.bpm = (60.0 * envelope_rate / best_period * 100.0).round() / 100.0;
    result.offset = (best_phase + phase as f64 * best_period) / envelope_rate;
    result.confidence = (best_score / 1.65).clamp(0.0, 1.0);
    result
}
