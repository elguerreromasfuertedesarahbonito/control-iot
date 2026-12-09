export const TWIN_UNIT = 1;
export const CAD_SCALE = 0.025;
export const TRACK_GAUGE = 1.66 * CAD_SCALE;
export const rad = degrees => degrees * Math.PI / 180;
const DRIVE_SPEED = 0.08;
const TURN_SPEED = 0.024;
const MAX_FRAME_MS = 50;
const MIN_BOOM = -26, MAX_BOOM = 48;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export const TWIN_COMMANDS = new Map([
  [1, { label: 'Avanzar', left: DRIVE_SPEED, right: DRIVE_SPEED }],
  [2, { label: 'Retroceder', left: -DRIVE_SPEED, right: -DRIVE_SPEED }],
  [3, { label: 'Orugas a la izquierda', left: -TURN_SPEED, right: TURN_SPEED }],
  [4, { label: 'Orugas a la derecha', left: TURN_SPEED, right: -TURN_SPEED }],
  [5, { label: 'Subir brazo', boom: 32 }],
  [6, { label: 'Bajar brazo', boom: -32 }],
  [7, { label: 'Cabina a la izquierda', turret: 66 }],
  [8, { label: 'Cabina a la derecha', turret: -66 }],
  [9, { label: 'Detener' }],
  [10, { label: 'Sonido', accessory: 'sound' }],
  [11, { label: 'Luz', accessory: 'light' }],
]);

export function armAngles(boom) {
  const absoluteStick = -67 + boom * 0.29;
  return { boom: rad(boom), stick: rad(absoluteStick - boom), bucket: rad(-5 + boom * 0.08 - absoluteStick) };
}

export class TwinMotion {
  constructor() { this.reset(); }

  reset() {
    this.pose = { x: 0, z: 0, yaw: 0, left: 0, right: 0, turret: 0, boom: 12, light: null, sound: null };
    this.stop();
  }

  stop() { this.active = null; }

  start(code, durationMs, at) {
    const command = TWIN_COMMANDS.get(code);
    if (!command || !Number.isFinite(at) || !Number.isFinite(durationMs) || durationMs < 1) return false;
    this.advance(at);
    if (code === 9) this.stop();
    else if (command.accessory) {
      this.pose[command.accessory] = this.pose[command.accessory] !== true;
      this.stop();
    } else this.active = { ...command, deadline: at + durationMs, at };
    return true;
  }

  advance(now) {
    const active = this.active;
    if (!active || !Number.isFinite(now) || now <= active.at) return false;
    const elapsed = Math.min(now, active.deadline) - active.at;
    const dt = Math.min(MAX_FRAME_MS, elapsed) / 1000;
    const pose = this.pose;
    if (active.left !== undefined) {
      const left = active.left * dt, right = active.right * dt;
      const angle = (right - left) / TRACK_GAUGE;
      const forward = (left + right) / 2;
      pose.x += forward * Math.cos(pose.yaw + angle / 2);
      pose.z -= forward * Math.sin(pose.yaw + angle / 2);
      pose.yaw = (pose.yaw + angle) % (2 * Math.PI);
      pose.left += left;
      pose.right += right;
    }
    if (active.boom) pose.boom = clamp(pose.boom + active.boom * dt, MIN_BOOM, MAX_BOOM);
    if (active.turret) pose.turret = clamp(pose.turret + active.turret * dt, -180, 180);
    const limit = active.boom ? pose.boom === (active.boom > 0 ? MAX_BOOM : MIN_BOOM)
      : active.turret && pose.turret === (active.turret > 0 ? 180 : -180);
    if (now >= active.deadline || limit) this.stop();
    else active.at = now;
    return dt > 0;
  }
}
