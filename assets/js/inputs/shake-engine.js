import { CONFIG } from './config.js';
import { validAngles } from './orientation-engine.js';

export const validVector = vector => [vector?.x, vector?.y, vector?.z].every(Number.isFinite);

export function projectVertical(vector, orientation) {
  if (!validVector(vector) || !validAngles(orientation)) return null;
  const beta = orientation.beta * Math.PI / 180;
  const gamma = orientation.gamma * Math.PI / 180;
  return Math.sin(beta) * vector.y
    + Math.cos(beta) * (Math.cos(gamma) * vector.z - Math.sin(gamma) * vector.x);
}

export function createVerticalEstimator() {
  const baseline = [];
  return {
    reset() { baseline.length = 0; },
    update(motion, angles, stable) {
      if (validVector(motion.acceleration)) return projectVertical(motion.acceleration, angles);
      const projected = projectVertical(motion.gravity, angles);
      if (projected === null) return null;
      if (baseline.length < 12) {
        if (!stable || Math.abs(Math.abs(projected) - 9.81) > 0.8 ||
            (baseline.length && Math.abs(projected - baseline[0]) > 0.8)) {
          baseline.length = 0;
        } else baseline.push(projected);
        return null;
      }
      return projected - baseline.reduce((sum, value) => sum + value, 0) / baseline.length;
    },
  };
}

export function createShakeEngine(config = CONFIG) {
  let onset = null;
  let lockedUntil = -Infinity;
  let lastAt = -Infinity;
  return {
    reset() { onset = null; lockedUntil = lastAt = -Infinity; },
    update(vertical, at) {
      if (!Number.isFinite(at) || at <= lastAt) return null;
      lastAt = at;
      if (!Number.isFinite(vertical)) {
        onset = null;
        return null;
      }
      if (at < lockedUntil) return null;
      if (onset) {
        const elapsed = at - onset.at;
        if (elapsed > config.shakeMaxMs) {
          onset = null;
          lockedUntil = at + config.shakeLockoutMs;
          return { kind: 'aborted' };
        }
        if (vertical * onset.direction <= -config.shakeThreshold * 0.65) {
          const command = onset.direction > 0 ? 'SUBIR_BRAZO' : 'BAJAR_BRAZO';
          onset = null;
          lockedUntil = at + config.shakeLockoutMs;
          return elapsed >= config.shakeMinMs ? { kind: 'pulse', command } : { kind: 'aborted' };
        }
        return null;
      }
      if (Math.abs(vertical) < config.shakeThreshold) return null;
      onset = { at, direction: Math.sign(vertical) };
      return { kind: 'onset' };
    },
  };
}
