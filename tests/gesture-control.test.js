import assert from 'node:assert/strict';
import test from 'node:test';
import { GestureControl } from '../assets/js/inputs/gesture-control.js';

function hand(side, { open = true, roll = 0, pinch = null, digits } = {}) {
  const points = [[0, 0, 0], [.08, -.18, 0], [.16, -.36, 0], [.24, -.42, 0], null];
  for (const [index, [x, y]] of [[-.30, -.80], [0, -1], [.26, -.88], [.46, -.71]].entries()) {
    const straight = digits?.[index] ?? (open && (pinch === null || index < 2));
    points.push([x, y, 0], [x, y - .30, 0], straight ? [x, y - .55, 0] : [x, y - .22, -.20],
      straight ? [x, y - .71, 0] : [x, y + .06, -.23]);
  }
  const [x, y, z] = points[8];
  points[4] = [x + (pinch ?? .82), y, z];
  const rotation = -roll * Math.PI / 180;
  const center = side === 'Left' ? .69 : .31;
  return { hand: side, landmarks: points.map(([x, y, z]) => ({
    x: center + (x * Math.cos(rotation) - y * Math.sin(rotation)) * .15,
    y: .52 + (x * Math.sin(rotation) + y * Math.cos(rotation)) * .15,
    z: z * .15,
  })) };
}

const palms = [hand('Left'), hand('Right')];
const drive = [hand('Left', { roll: -32 }), hand('Right')];
const cabin = [hand('Left'), hand('Right', { pinch: .08 })];
const fists = [hand('Left', { open: false }), hand('Right', { open: false })];
const light = [hand('Left'), hand('Right', { digits: [true, false, false, true] })];

function setup(pulse = () => Promise.resolve(true)) {
  const calls = [];
  const control = new GestureControl({
    move(command) { calls.push(command); return true; },
    release() { calls.push('RELEASE'); return true; },
    stop() { calls.push('STOP'); },
    toggleLight() { calls.push('LUZ'); return pulse(); },
  });
  const feed = (hands, first, last, available = true) => {
    for (let now = first; now <= last; now += 50) {
      control.tick(now);
      control.sample(hands, now, {}, available);
    }
  };
  return { calls, control, feed };
}

test('calibra automáticamente con dos palmas estables y exige neutral antes de mover', () => {
  const { control, feed, calls } = setup();
  feed(palms, 0, 200);
  feed([palms[0]], 250, 400);
  feed(palms, 450, 850);
  assert.equal(control.calibration, null);
  feed(palms, 900, 1200);
  assert.ok(control.calibration);
  assert.deepEqual(calls, []);
  feed(drive, 1250, 1550);
  assert.deepEqual(calls, ['GIRAR_IZQUIERDA']);
});

test('índice y meñique de la derecha alternan la luz una vez por gesto, sin enviar DETENER al volver a neutral', async () => {
  const { feed, calls, control } = setup();
  feed(palms, 0, 750);
  feed(light, 800, 1200);
  assert.equal(control.reading.command, 'LUZ');
  assert.deepEqual(calls, []);
  feed(light, 1250, 2000);
  await Promise.resolve();
  feed(light, 2050, 2550);
  assert.deepEqual(calls, ['LUZ']);
  feed(palms, 2600, 2900);
  feed(light, 2950, 3450);
  assert.deepEqual(calls, ['LUZ', 'LUZ']);
});

test('girar orugas y pedir luz a la vez se descarta, y dos puños detienen durante el pulso', () => {
  const { feed, calls, control } = setup(() => new Promise(() => {}));
  feed(palms, 0, 750);
  feed([drive[0], light[1]], 800, 1400);
  assert.equal(control.reading.reason, 'conflict');
  assert.deepEqual(calls, []);
  feed(palms, 1450, 1750);
  feed(light, 1800, 2300);
  feed(fists, 2350, 2500);
  assert.deepEqual(calls, ['LUZ', 'STOP']);
});

test('mantener un gesto produce una sola pulsación de hasta un segundo', () => {
  const { feed, calls } = setup();
  feed(palms, 0, 750);
  feed(cabin, 800, 2500);
  assert.deepEqual(calls, ['CERRAR_PALA', 'RELEASE']);
  feed(palms, 2550, 2850);
  feed(cabin, 2900, 3200);
  assert.deepEqual(calls, ['CERRAR_PALA', 'RELEASE', 'CERRAR_PALA']);
});

test('perder una mano libera al instante y recuperar el mismo gesto no repite la orden', () => {
  const { feed, calls } = setup();
  feed(palms, 0, 750);
  feed(drive, 800, 1100);
  feed([palms[0]], 1150, 1150);
  feed(drive, 1200, 1700);
  assert.deepEqual(calls, ['GIRAR_IZQUIERDA', 'RELEASE']);
  feed(palms, 1750, 2000);
  feed(cabin, 2050, 2350);
  assert.equal(calls.at(-1), 'CERRAR_PALA');
});

test('ambos puños y DETENER mantienen el control bloqueado hasta retirar una mano y volver a neutral', () => {
  const { control, feed, calls } = setup();
  feed(palms, 0, 750);
  feed(fists, 800, 1200);
  feed(palms, 1250, 1550);
  feed(drive, 1600, 1900);
  assert.deepEqual(calls, ['STOP']);
  feed([], 1950, 1950);
  feed(palms, 2000, 2300);
  feed(drive, 2350, 2650);
  assert.equal(control.pause(true), true);
  feed(drive, 2700, 3000);
  assert.deepEqual(calls, ['STOP', 'GIRAR_IZQUIERDA', 'RELEASE']);
});

test('sin reserva se puede calibrar y leer, pero una reconexión exige neutral nuevo', () => {
  const { control, feed, calls } = setup();
  feed(palms, 0, 750, false);
  assert.ok(control.calibration);
  feed(drive, 800, 1350);
  assert.equal(control.reading.command, 'GIRAR_IZQUIERDA');
  assert.deepEqual(calls, []);
  feed(palms, 1400, 1700);
  feed(drive, 1750, 2050);
  feed(drive, 2100, 2150, false);
  feed(drive, 2200, 2650);
  assert.deepEqual(calls, ['GIRAR_IZQUIERDA', 'RELEASE']);
});
