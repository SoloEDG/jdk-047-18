import type { BandDocument, PerformanceFrame } from './types';
import { DEFAULT_MAX_GLIDE } from '../features/legato/model/defaults';
export function copyDocument(document: BandDocument): BandDocument {
  return structuredClone(document);
}
export function frameDocument(frame: PerformanceFrame, size: number): BandDocument {
  return {
    size,
    seed: [...frame.input],
    rule: structuredClone(frame.rule),
    voices: structuredClone(frame.voices),
    rhythm: structuredClone(frame.rhythm),
    legato: { maxGlide: frame.legato?.maxGlide ?? DEFAULT_MAX_GLIDE },
  };
}
