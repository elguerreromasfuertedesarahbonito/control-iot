import { Group, CylinderGeometry, InstancedMesh, Mesh, MeshStandardMaterial, Object3D,
  PointLight, Vector3 } from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/loaders/GLTFLoader.js';
import { armAngles, CAD_SCALE, rad } from './twin-motion.js';

const URL_MODELO = new URL('../models/mini-excavadora.glb', import.meta.url);
const TRACK_CENTER = 1.03, TRACK_RADIUS = 0.36, SHOES = 45;
const STRAIGHT = TRACK_CENTER * 2, ARC = Math.PI * TRACK_RADIUS;
const LOOP = 2 * (STRAIGHT + ARC);
const JOINT = [0.53, 0.54, 0.51];
const ELBOW = [1.47, 0.683, 0];
const UP = new Vector3(0, 1, 0);

const group = (parent, name, position = [0, 0, 0]) => {
  const node = new Group();
  node.name = name;
  node.position.set(...position);
  parent.add(node);
  return node;
};

function shoePose(distance, output) {
  const s = ((distance % LOOP) + LOOP) % LOOP;
  if (s < STRAIGHT) {
    output.position.set(-TRACK_CENTER + s, TRACK_RADIUS, 0);
    output.rotation.z = 0;
  } else if (s < STRAIGHT + ARC) {
    const angle = Math.PI / 2 - (s - STRAIGHT) / TRACK_RADIUS;
    output.position.set(TRACK_CENTER + TRACK_RADIUS * Math.cos(angle), TRACK_RADIUS * Math.sin(angle), 0);
    output.rotation.z = angle - Math.PI / 2;
  } else if (s < 2 * STRAIGHT + ARC) {
    output.position.set(TRACK_CENTER - (s - STRAIGHT - ARC), -TRACK_RADIUS, 0);
    output.rotation.z = -Math.PI;
  } else {
    const angle = -Math.PI / 2 - (s - 2 * STRAIGHT - ARC) / TRACK_RADIUS;
    output.position.set(-TRACK_CENTER + TRACK_RADIUS * Math.cos(angle), TRACK_RADIUS * Math.sin(angle), 0);
    output.rotation.z = angle - Math.PI / 2;
  }
  output.updateMatrix();
}

function piston(parent, base, head, radius, maxTube) {
  const body = new Mesh(new CylinderGeometry(radius, radius, 1, 16),
    new MeshStandardMaterial({ color: 0x24343c, roughness: 0.64, metalness: 0.14 }));
  const rod = new Mesh(new CylinderGeometry(radius * 0.58, radius * 0.58, 1, 16),
    new MeshStandardMaterial({ color: 0x9eb4bd, roughness: 0.34, metalness: 0.55 }));
  body.castShadow = rod.castShadow = true;
  parent.add(body, rod);
  const a = new Vector3(), b = new Vector3(), dir = new Vector3();
  return () => {
    parent.worldToLocal(base.getWorldPosition(a));
    parent.worldToLocal(head.getWorldPosition(b));
    dir.subVectors(b, a);
    const length = dir.length();
    if (length < 0.001) return;
    dir.divideScalar(length);
    const tube = Math.min(maxTube, length * 0.78);
    body.scale.y = tube;
    body.position.copy(a).addScaledVector(dir, tube / 2);
    body.quaternion.setFromUnitVectors(UP, dir);
    rod.scale.y = length - tube + 0.023;
    rod.position.copy(a).addScaledVector(dir, (tube + length) / 2);
    rod.quaternion.copy(body.quaternion);
  };
}

/** The GLB supplies the original geometry. This graph supplies the moving joints. */
export function assembleTwin(source) {
  const root = new Group();
  root.name = 'excavadora';
  root.scale.setScalar(CAD_SCALE);
  const chassis = group(root, 'chassis');
  const turret = group(chassis, 'turret_pivot', [0, 1.06, 0]);
  const boom = group(turret, 'boom_pivot', JOINT);
  const stick = group(boom, 'stick_pivot', ELBOW);
  const bucket = group(stick, 'bucket_pivot', [1.05, 0, 0]);
  const cab = group(turret, 'cabina', [0, 0, -0.42]);
  const meshes = new Map(source.children.map(mesh => [mesh.name, mesh]));
  const mount = (parent, name, offset = [0, 0, 0]) => {
    const original = meshes.get(name);
    if (!original?.isMesh) throw new Error('Falta la pieza ' + name + ' en el GLB.');
    const mesh = original.clone();
    mesh.name = name + '_mesh';
    mesh.position.set(...offset);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  mount(chassis, 'chassis');
  mount(turret, 'turret');
  mount(turret, 'boom_support');
  mount(cab, 'cab');
  mount(boom, 'boom');
  mount(stick, 'stick');
  mount(bucket, 'bucket');
  const shoe = meshes.get('shoe');
  if (!shoe?.isMesh) throw new Error('Faltan las zapatas de OpenSCAD.');
  const dummy = new Object3D();
  const tracks = [-1, 1].map(side => {
    const name = side < 0 ? 'left' : 'right';
    const pivot = group(chassis, 'track_' + name, [0, 0.412, side * 0.83]);
    mount(pivot, 'track_' + name);
    const wheels = [-1.03, -0.54, 0, 0.54, 1.03].map(x => {
      const large = Math.abs(x) > 0.9;
      const wheel = mount(pivot, 'wheel_' + name + (large ? '_large' : '_small'),
        [x, large ? 0 : -0.035, side * 0.266]);
      return { wheel, radius: large ? 0.264 : 0.184 };
    });
    const belt = new InstancedMesh(shoe.geometry, shoe.material, SHOES);
    belt.castShadow = true;
    belt.receiveShadow = true;
    belt.frustumCulled = false;
    pivot.add(belt);
    return distance => {
      const phase = distance / CAD_SCALE;
      for (let i = 0; i < SHOES; i++) {
        shoePose(i * LOOP / SHOES + phase, dummy);
        belt.setMatrixAt(i, dummy.matrix);
      }
      belt.instanceMatrix.needsUpdate = true;
      for (const { wheel, radius } of wheels) wheel.rotation.z = -phase / radius;
    };
  });
  const movePrimary = piston(turret, group(turret, 'piston_base', [0.697, 0.29, 0.743]),
    group(boom, 'piston_ojo', [0.833, 0.49, 0.233]), 0.069, 0.54);
  const moveSecondary = piston(boom, group(boom, 'piston_codo_base', [0.99715, 0.711, 0.202]),
    group(stick, 'piston_codo_ojo', [0.43, 0.062, 0.202]), 0.049, 0.34);
  const lamp = new PointLight(0xffb629, 0, 0.08);
  lamp.position.set(-0.51, 1.91, 0.105);
  cab.add(lamp);

  function update(pose) {
    root.position.set(pose.x, 0, pose.z);
    chassis.rotation.y = pose.yaw;
    turret.rotation.y = rad(pose.turret);
    const arm = armAngles(pose.boom);
    boom.rotation.z = arm.boom;
    stick.rotation.z = arm.stick;
    bucket.rotation.z = arm.bucket;
    tracks[0](pose.left); tracks[1](pose.right);
    root.updateMatrixWorld(true);
    movePrimary(); moveSecondary();
    lamp.intensity = pose.light ? 0.12 : 0;
  }
  function dispose() {
    const geometries = new Set(), materials = new Set();
    for (const parent of [root, source]) parent.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }
  return { root, update, dispose };
}

export async function loadTwin() {
  const { scene } = await new GLTFLoader().loadAsync(URL_MODELO.href);
  return assembleTwin(scene);
}
