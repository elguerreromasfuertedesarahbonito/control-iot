import { calibrateNeutral, classifyGesture } from './gesture-engine.js';

const CALIBRATION_MS = 450;
const STABLE_MS = 250;
const MAX_MOVEMENT_MS = 1000;

export class GestureControl {
  constructor({ move, release, stop }) {
    Object.assign(this, { move, release, stop });
    this.reset();
  }

  reset() {
    this.pause();
    this.calibration = null;
    this.reference = null;
    this.waitForHandsOut = false;
    this.reading = { kind: 'lost' };
  }

  pause(requireHandsOut = false) {
    const released = this.active != null && this.release();
    this.active = this.candidate = null;
    this.neutral = false;
    this.reference = null;
    this.waitForHandsOut ||= requireHandsOut;
    return released;
  }

  tick(now) {
    if (this.active && now >= this.deadline) this.pause();
  }

  sample(hands, now, settings, available) {
    const reading = classifyGesture(hands, this.calibration, this.reading.command, settings);
    this.reading = reading;
    if (reading.kind === 'lost') {
      this.pause();
      this.waitForHandsOut = false;
      return 'Muestra ambas palmas frente a la cámara.';
    }
    if (this.waitForHandsOut) return 'Retira una mano del encuadre y vuelve a mostrar ambas palmas para continuar.';
    if (reading.kind === 'stop' && this.calibration && available) {
      if (!this.pause(true)) this.stop();
      return 'DETENER solicitado. Retira una mano del encuadre para rearmar.';
    }

    if (!this.calibration) {
      const pose = calibrateNeutral(hands, settings);
      if (!pose) {
        this.reference = null;
        return 'Abre ambas palmas, verticales y separadas.';
      }
      const previous = this.reference?.pose;
      if (!previous || previous.swapHandedness !== pose.swapHandedness ||
          Math.abs(previous.roll - pose.roll) > 6 || Math.abs(previous.pitch - pose.pitch) > 6) {
        this.reference = { pose, at: now };
      }
      if (now - this.reference.at < CALIBRATION_MS) return 'Calibrando. Mantén ambas palmas quietas.';
      this.calibration = pose;
      this.reference = null;
      return 'Calibración lista. Mantén las palmas en posición neutral.';
    }

    if (!available) {
      this.pause();
      return 'Sin control. Comprueba la reserva y la conexión WSS.';
    }
    if (reading.kind === 'ambiguous') {
      this.pause();
      return reading.reason === 'conflict' ? 'Gestos incompatibles. Vuelve a neutral.' : 'Gesto ambiguo. Vuelve a neutral.';
    }
    if (this.active && reading.command !== this.active) this.pause();
    const candidate = reading.command ?? 'neutral';
    if (candidate !== this.candidate) {
      this.candidate = candidate;
      this.since = now;
    }
    if (now - this.since >= STABLE_MS) {
      if (candidate === 'neutral') this.neutral = true;
      else if (this.neutral && !this.active) {
        if (!this.move(candidate)) {
          this.pause();
          return 'Orden sin enviar. Vuelve a neutral cuando el control esté disponible.';
        }
        this.active = candidate;
        this.deadline = now + MAX_MOVEMENT_MS;
      }
    }
    if (this.active) return 'Orden solicitada. Abre ambas palmas para liberar.';
    if (!this.neutral) return 'Mantén ambas palmas en posición neutral para habilitar.';
    return candidate === 'neutral' ? 'Listo. Haz un gesto para mover.' : 'Validando el gesto…';
  }
}
