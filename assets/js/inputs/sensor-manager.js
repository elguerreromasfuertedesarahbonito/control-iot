import { validAngles } from './orientation-engine.js';

function vector(value) {
  return value ? { x: value.x, y: value.y, z: value.z } : null;
}

function eventTime(event) {
  const now = performance.now();
  return Number.isFinite(event.timeStamp) && event.timeStamp > 0 && event.timeStamp <= now
    ? event.timeStamp : now;
}

function requestPermission(type) {
  try {
    return typeof type?.requestPermission === 'function'
      ? type.requestPermission() : type ? 'granted' : 'unavailable';
  } catch (error) {
    return Promise.reject(error);
  }
}

export function createSensorManager({ onOrientation, onMotion, target = window }) {
  let generation = 0;
  let listening = false;

  function orientation(event) {
    const sample = { alpha: event.alpha, beta: event.beta, gamma: event.gamma, at: eventTime(event) };
    onOrientation(validAngles(sample) ? sample : null);
  }

  function motion(event) {
    onMotion({ acceleration: vector(event.acceleration), gravity: vector(event.accelerationIncludingGravity),
      rotation: event.rotationRate ? {
        alpha: event.rotationRate.alpha, beta: event.rotationRate.beta, gamma: event.rotationRate.gamma,
      } : null,
      at: eventTime(event) });
  }

  function stop() {
    ++generation;
    target.removeEventListener('deviceorientation', orientation);
    target.removeEventListener('devicemotion', motion);
    listening = false;
  }

  return {
    get listening() { return listening; },
    stop,
    async start() {
      if (listening) return true;
      if (!target.isSecureContext) throw new Error('Abre la página por HTTPS para activar sensores.');
      const angle = target.DeviceOrientationEvent;
      const movement = target.DeviceMotionEvent;
      if (!angle) throw new Error('El navegador no ofrece lecturas de orientación.');
      const epoch = ++generation;
      const [orientationPermission, motionPermission] = await Promise.allSettled(
        [requestPermission(angle), requestPermission(movement)]);
      if (epoch !== generation) return false;
      if (orientationPermission.status !== 'fulfilled' || orientationPermission.value !== 'granted') {
        throw new Error('El navegador denegó el permiso de orientación.');
      }
      target.addEventListener('deviceorientation', orientation);
      if (motionPermission.status === 'fulfilled' && motionPermission.value === 'granted') {
        target.addEventListener('devicemotion', motion);
      }
      listening = true;
      return true;
    },
  };
}
