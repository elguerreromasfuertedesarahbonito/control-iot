import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TwinMotion, rad } from '../assets/js/twin-motion.js';
import { TwinSync } from '../assets/js/twin-sync.js';
import { assembleTwin } from '../assets/js/twin-model.js';
import { GLTFLoader } from '../assets/vendor/three/loaders/GLTFLoader.js';
import { Box3, Vector3 } from '../assets/vendor/three/three.module.js';

const id = value => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
const time = value => new Date(value * 1000).toISOString();
const welcome = { tipo: 'bienvenida', origen: 'TELEMETRIA', id_vehiculo: 1,
  estado: { codigo: 1, fecha_actualizacion: time(10) } };
const manual = (code, event, at, extras = {}) => ({
  tipo: 'estado', origen: 'MANUAL', id_vehiculo: 1, id_evento: id(event),
  estado: { id_vehiculo: 1, id_comando: 100 + code, codigo: code, fecha_actualizacion: time(at) },
  ...extras,
});
function advance(motion, from, to) {
  for (let now = from + 20; now <= to; now += 20) motion.advance(now);
}

test('la cabina usa 7/8 con signos opuestos y las orugas giran diferencialmente', () => {
  const motion = new TwinMotion();
  motion.start(7, 1000, 0);
  advance(motion, 0, 1000);
  assert.ok(Math.abs(motion.pose.turret - 66) < 0.001);
  motion.start(8, 1000, 1000);
  advance(motion, 1000, 2000);
  assert.ok(Math.abs(motion.pose.turret) < 0.001);
  motion.start(3, 400, 2000);
  advance(motion, 2000, 2400);
  assert.ok(motion.pose.left < 0 && motion.pose.right > 0 && motion.pose.yaw > 0);
  assert.equal(motion.pose.x, 0);
});

test('plazo, STOP y pausas de renderizado no prolongan una orden', () => {
  const motion = new TwinMotion();
  motion.start(1, 1000, 0);
  advance(motion, 0, 1200);
  assert.ok(Math.abs(motion.pose.x - 0.08) < 0.001);
  assert.equal(motion.active, null);
  motion.start(2, 1000, 1200);
  motion.advance(9000);
  assert.ok(Math.abs(motion.pose.x - 0.076) < 0.001);
  motion.start(5, 10000, 9000);
  advance(motion, 9000, 11000);
  assert.equal(motion.pose.boom, 48);
  assert.equal(motion.active, null);
  motion.start(6, 1000, 11000);
  motion.start(9, 1000, 11000);
  assert.equal(motion.active, null);
});

test('solo aplica eventos WSS de la unidad, nuevos y autorizados por su contexto', () => {
  let now = 0;
  const sync = new TwinSync({ clock: () => now });
  sync.setVehicle(1);
  sync.setOnline(true);
  assert.equal(sync.observe(manual(1, 1, 10)), false);
  sync.observe(welcome);
  assert.equal(sync.motion.active, null);
  assert.equal(sync.observe(manual(1, 1, 9)), false);
  assert.equal(sync.observe(manual(1, 1, 11, { id_vehiculo: 2 })), false);
  assert.equal(sync.observe(manual(1, 1, 11, { duracion_ms: 10001 })), false);
  assert.equal(sync.observe(manual(7, 1, 11, { duracion_ms: 4000 })), true);
  assert.equal(sync.motion.active.deadline, 4000);
  assert.equal(sync.observe(manual(8, 1, 11)), false);
  sync.setStopping(true);
  assert.equal(sync.observe(manual(8, 3, 12)), false);
  now = 10;
  assert.equal(sync.observe(manual(9, 4, 12)), true);
  sync.rendered(26);
  assert.equal(sync.latency, 16);
  sync.setStopping(false);
  sync.observe(manual(10, 5, 13));
  sync.observe(manual(10, 5, 13));
  sync.observe(manual(11, 6, 13));
  assert.equal(sync.motion.pose.sound, true);
  assert.equal(sync.motion.pose.light, true);
  sync.setOnline(false);
  assert.equal(sync.motion.pose.light, null);
  sync.setOnline(true);
  sync.observe(welcome);
  assert.equal(sync.observe(manual(10, 5, 13)), false);
  assert.equal(sync.motion.active, null);
});

test('DEMO requiere inicio nuevo, orden creciente y detiene la pose en pausa o cancelación', () => {
  const sync = new TwinSync({ clock: () => 0 });
  sync.setVehicle(1);
  sync.setOnline(true);
  sync.observe(welcome);
  const meta = { origen: 'DEMO', id_vehiculo: 1, id_demo: 4, id_ejecucion: id(10) };
  const step = { ...meta, tipo: 'comando', orden: 1, codigo: 1, id_comando: 101, duracion_ms: 750 };
  assert.equal(sync.observe(step), false);
  sync.observe({ ...meta, tipo: 'inicio' });
  assert.equal(sync.observe(step), true);
  assert.equal(sync.observe(step), false);
  sync.observe({ ...meta, tipo: 'pausa', orden: 1 });
  assert.equal(sync.motion.active, null);
  assert.equal(sync.observe({ ...step, orden: 2 }), true);
  sync.observe({ ...meta, tipo: 'cancelado' });
  assert.equal(sync.motion.active, null);
  sync.setOnline(false);
  sync.setOnline(true);
  sync.observe(welcome);
  sync.observe({ ...meta, tipo: 'inicio' });
  assert.equal(sync.observe(step), false);
});

test('el GLB real carga, conserva la jerarquía de los pivotes y cabe en la escala declarada', async () => {
  const bytes = await readFile(new URL('../assets/models/mini-excavadora.glb', import.meta.url));
  assert.ok(bytes.byteLength < 10_000_000);
  const glb = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { scene } = await new GLTFLoader().parseAsync(glb, '');
  const { root, update, dispose } = assembleTwin(scene);
  const motion = new TwinMotion();
  update(motion.pose);
  const node = name => root.getObjectByName(name);
  assert.equal(node('cabina').parent.name, 'turret_pivot');
  assert.equal(node('bucket_pivot').parent.name, 'stick_pivot');
  assert.equal(node('stick_pivot').parent.name, 'boom_pivot');
  assert.equal(node('track_left').parent.name, 'chassis');
  const box = new Box3().setFromObject(root);
  assert.ok(box.getSize(new Vector3()).x > 0.095 && box.getSize(new Vector3()).x < 0.11);
  const eye = node('piston_ojo').getWorldPosition(new Vector3());
  update({ ...motion.pose, turret: 24, boom: 48, right: 0.04 });
  assert.equal(node('turret_pivot').rotation.y, rad(24));
  assert.ok(node('piston_ojo').getWorldPosition(new Vector3()).distanceTo(eye) > 0.005);
  dispose();
});
