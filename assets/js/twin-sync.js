import { TWIN_COMMANDS, TWIN_UNIT, TwinMotion } from './twin-motion.js';

const MANUAL_PULSE_MS = 1000;
const MAX_MANUAL_MS = 10000;
const MAX_DEMO_MS = 60000;
const MAX_TRACKED = 256;
const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const duration = (value, max) => positive(value) && value <= max;
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)
  ? Date.parse(value.replace(/(\.\d{3})\d+/, '$1') + (/(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? '' : 'Z')) : NaN;

/** Observa el socket compartido. Una respuesta HTTP jamás activa el modelo. */
export class TwinSync {
  constructor({ motion = new TwinMotion(), clock = () => performance.now(), onChange = () => {} } = {}) {
    this.motion = motion;
    this.clock = clock;
    this.onChange = onChange;
    this.vehicle = null;
    this.online = false;
    this.ready = false;
    this.manual = new Set();
    this.runs = new Set();
    this.run = null;
    this.latestAt = -Infinity;
    this.command = null;
    this.latency = null;
    this.stopping = false;
  }

  setVehicle(id) {
    if (id === this.vehicle) return;
    this.vehicle = id;
    this.online = this.ready = false;
    this.manual.clear();
    this.runs.clear();
    this.run = this.command = this.latency = null;
    this.stopping = false;
    this.latestAt = -Infinity;
    this.motion.reset();
    this.onChange();
  }

  setOnline(value) {
    this.online = value;
    if (!value) {
      this.ready = false;
      this.run = null;
      this.motion.pose.light = this.motion.pose.sound = null;
      this.stop();
    } else this.onChange();
  }

  stop() {
    this.motion.stop();
    this.onChange();
  }

  // Solo frena la vista de una orden pendiente. La parada física se envía por el coordinador.
  localStop() {
    this.run = null;
    this.stop();
  }

  setStopping(value) {
    if (value === this.stopping) return;
    this.stopping = value;
    if (value) this.localStop();
  }

  rendered(now) {
    if (this.command && this.latency === null) {
      this.latency = Math.max(0, Math.round(now - this.command.at));
      this.onChange();
    }
  }

  remember(set, key) {
    if (set.has(key)) return false;
    set.add(key);
    if (set.size > MAX_TRACKED) set.delete(set.values().next().value);
    return true;
  }

  apply(code, ms, mode) {
    const at = this.clock();
    if (!this.motion.start(code, ms, at)) return false;
    this.command = { code, label: TWIN_COMMANDS.get(code).label, at, mode };
    this.latency = null;
    this.onChange();
    return true;
  }

  observe(event) {
    if (!this.online || this.vehicle !== TWIN_UNIT || event?.id_vehiculo !== this.vehicle) return false;
    if (event.tipo === 'bienvenida' && event.origen === 'TELEMETRIA') {
      this.ready = true;
      const at = timestamp(event.estado?.fecha_actualizacion);
      if (Number.isFinite(at)) this.latestAt = Math.max(this.latestAt, at);
      this.stop();
      return false;
    }
    if (!this.ready) return false;
    if (event.tipo === 'error' && event.origen === 'TELEMETRIA') {
      this.localStop();
      return false;
    }
    if (event.tipo === 'estado' && event.origen === 'MANUAL') {
      const code = event.estado?.codigo;
      const at = timestamp(event.estado?.fecha_actualizacion);
      const ms = event.duracion_ms ?? MANUAL_PULSE_MS;
      if ((this.stopping && code !== 9) || event.estado?.id_vehiculo !== this.vehicle || !positive(event.estado.id_comando) ||
          !uuid(event.id_evento) || !TWIN_COMMANDS.has(code) || !duration(ms, MAX_MANUAL_MS) ||
          (Number.isFinite(at) && at < this.latestAt) || !this.remember(this.manual, event.id_evento.toLowerCase())) return false;
      if (Number.isFinite(at)) this.latestAt = at;
      this.run = null;
      return this.apply(code, ms, 'REAL');
    }
    if (this.stopping || event.origen !== 'DEMO' || !uuid(event.id_ejecucion) || !positive(event.id_demo)) return false;
    const key = event.id_ejecucion.toLowerCase();
    if (event.tipo === 'inicio') {
      if (!this.remember(this.runs, key)) return false;
      this.run = { key, demo: event.id_demo, order: 0, paused: false };
      this.stop();
      return false;
    }
    if (this.run?.key !== key || this.run.demo !== event.id_demo) return false;
    if (event.tipo === 'comando') {
      if (!positive(event.orden) || event.orden <= this.run.order || !positive(event.id_comando) ||
          !TWIN_COMMANDS.has(event.codigo) || !duration(event.duracion_ms, MAX_DEMO_MS)) return false;
      this.run.order = event.orden;
      this.run.paused = false;
      return this.apply(event.codigo, event.duracion_ms, 'DEMO');
    }
    if (event.tipo === 'pausa' && event.orden === this.run.order && !this.run.paused) {
      this.run.paused = true;
      this.stop();
    }
    if (event.tipo === 'fin' || event.tipo === 'cancelado') this.localStop();
    return false;
  }
}
