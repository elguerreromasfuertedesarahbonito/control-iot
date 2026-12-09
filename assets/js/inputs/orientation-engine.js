import { CONFIG } from './config.js';

export const wrapDegrees = value => ((value + 180) % 360 + 360) % 360 - 180;

export function validAngles(value) {
  return [value?.alpha, value?.beta, value?.gamma].every(Number.isFinite)
    && value.alpha >= 0 && value.alpha <= 360
    && Math.abs(value.beta) <= 180 && Math.abs(value.gamma) <= 90;
}

export function createOrientationEngine(config = CONFIG) {
  let filtered = null;
  let previous = null;
  let lastAt = null;
  const cabinConflictDegrees = config.cabinConflictDegrees ?? config.cabinDegrees;
  const axes = ['alpha', 'beta', 'gamma'];
  const trackAxes = [
    ['beta', config.trackDegrees, 'AVANZAR', 'RETROCEDER'],
    ['gamma', config.trackDegrees, 'GIRAR_DERECHA', 'GIRAR_IZQUIERDA'],
  ];

  return {
    reset() { filtered = previous = lastAt = null; },
    update(sample, neutral) {
      if (!validAngles(sample) || !validAngles(neutral) || !Number.isFinite(sample.at)) {
        return { kind: 'lost', command: null };
      }
      if (lastAt !== null && sample.at <= lastAt) return null;
      const delta = Object.fromEntries(axes.map(axis => [axis, wrapDegrees(sample[axis] - neutral[axis])]));
      const mix = lastAt === null ? 1 : 1 - Math.exp(-(sample.at - lastAt) / 65);
      filtered = Object.fromEntries(axes.map(axis => [axis, filtered
        ? wrapDegrees(filtered[axis] + mix * wrapDegrees(delta[axis] - filtered[axis])) : delta[axis]]));
      lastAt = sample.at;
      const candidates = trackAxes.flatMap(([axis, threshold, positive, negative]) => {
        const value = filtered[axis];
        const command = value > 0 ? positive : negative;
        const limit = previous === command ? threshold - config.hysteresisDegrees : threshold;
        return Math.abs(value) >= limit ? [command] : [];
      });
      const cabin = filtered.alpha > 0 ? 'ABRIR_PALA' : 'CERRAR_PALA';
      const continuingCabin = previous === cabin;
      // Una deriva pequeña de rotación durante una inclinación no constituye un segundo gesto.
      const cabinLimit = continuingCabin ? config.cabinDegrees - config.hysteresisDegrees
        : candidates.length ? cabinConflictDegrees : config.cabinDegrees;
      if (Math.abs(filtered.alpha) >= cabinLimit) candidates.push(cabin);
      previous = candidates.length === 1 ? candidates[0] : null;
      return {
        kind: candidates.length > 1 ? 'conflict' : previous ? 'movement' : 'neutral',
        reason: candidates.length > 1 ? 'conflict' : null,
        command: previous,
        delta: filtered,
      };
    },
  };
}

export function calibrateAngles(samples) {
  if (samples.length < 5 || !samples.every(validAngles)) return null;
  const reference = samples[0];
  const neutral = {};
  for (const axis of ['alpha', 'beta', 'gamma']) {
    const differences = samples.map(sample => wrapDegrees(sample[axis] - reference[axis]));
    if (Math.max(...differences) - Math.min(...differences) > 5) return null;
    neutral[axis] = wrapDegrees(reference[axis] + differences.reduce((sum, delta) => sum + delta, 0) / samples.length);
  }
  neutral.alpha = (neutral.alpha + 360) % 360;
  return validAngles(neutral) ? neutral : null;
}
