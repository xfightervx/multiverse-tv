import { FrameAnalyzer } from './features';
import { classifyViseme, mapFeatures } from './tokenize';
import type { MouthParams, Viseme } from './types';

/**
 * Real-time lip-sync from an AnalyserNode (e.g. a microphone). Same feature → mouth mapping as the
 * offline tokenizer, but with self-adapting noise floor / peak trackers instead of clip percentiles.
 */
export class LiveLipSync {
  private analyzer: FrameAnalyzer;
  private frame: Float32Array<ArrayBuffer>;
  private noiseDb = -60;
  private peakDb = -20;
  private state: MouthParams = { open: 0, width: 0.5, round: 0.2 };

  constructor(private node: AnalyserNode) {
    this.analyzer = new FrameAnalyzer(node.context.sampleRate, node.fftSize);
    this.frame = new Float32Array(node.fftSize);
  }

  update(): MouthParams & { level: number; viseme: Viseme } {
    this.node.getFloatTimeDomainData(this.frame);
    const f = this.analyzer.analyze(this.frame);
    const db = 10 * Math.log10(f.vowel + 1e-12);
    // noise floor: drops instantly, creeps up slowly; peak: jumps up instantly, decays slowly
    this.noiseDb = db < this.noiseDb ? db : this.noiseDb + 0.02;
    this.peakDb = Math.max(db, this.peakDb - 0.03, this.noiseDb + 20);
    const floor = this.noiseDb + 6;
    const level = Math.min(1, Math.max(0, (db - floor) / (this.peakDb - floor)));
    const target = mapFeatures(level, f.f1, f.f2, f.highRatio);
    const s = this.state;
    s.open += (target.open - s.open) * (target.open > s.open ? 0.6 : 0.35);
    s.width += (target.width - s.width) * 0.3;
    s.round += (target.round - s.round) * 0.3;
    return { ...s, level, viseme: classifyViseme(s, level, f.highRatio) };
  }
}
