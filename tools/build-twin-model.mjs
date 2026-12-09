import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Color, CylinderGeometry, ExtrudeGeometry, Matrix4, Shape, ShapeUtils,
  SphereGeometry, SRGBColorSpace, Vector2 } from '../assets/vendor/three/three.module.js';

const source = new URL('../assets/models/mini-excavadora.scad', import.meta.url);
const target = new URL('../assets/models/mini-excavadora.glb', import.meta.url);
const scad = readFileSync(source, 'utf8').replaceAll('\r\n', '\n');

// Compile the supplied SCAD with its colors and native axes. Split the
// assembly at its own joint transforms so the meshes keep local coordinates.
function between(text, start, end) {
  const first = text.indexOf(start);
  const last = text.indexOf(end, first + start.length);
  if (first < 0 || last < 0) throw new Error('SCAD: no se encontró ' + start);
  return text.slice(first + start.length, last);
}

const parts = {
  chassis: 'tren_de_rodaje();',
  turret: 'carroceria();',
  cab: 'cabina();',
  boom_support: between(scad, '    hidraulico(base_principal,', '    translate(apoyo) {').split('\n').slice(1).join('\n')
    + 'translate([0.53,0.54,0.51]) {' + between(scad, '    translate(apoyo) {', '        rotate([0,0,elevacion]) {') + '}',
  boom: between(scad, '        rotate([0,0,elevacion]) {', '            hidraulico(base_secundaria,'),
  stick: 'balancin(0);',
  bucket: 'cucharon();',
  track_left: 'pista_web(-1);',
  track_right: 'pista_web(1);',
  wheel_left_large: 'translate([-1.03,0,0.266]) rueda_oruga(1.03,-1,0);',
  wheel_right_large: 'translate([-1.03,0,-0.266]) rueda_oruga(1.03,1,0);',
  wheel_left_small: 'translate([0,0.035,0.266]) rueda_oruga(0,-1,0);',
  wheel_right_small: 'translate([0,0.035,-0.266]) rueda_oruga(0,1,0);',
  shoe: 'zapata_web();',
};
const compilation = scad.slice(0, scad.lastIndexOf('scale(escala_mm) rotate'))
  .replace('    oruga(-1, fase_oruga_izquierda);', '').replace('    oruga(1, fase_oruga_derecha);', '')
  .replace('    translate([0,0,-0.42]) cabina();', '')
  .replace('    translate([1.05,0,0]) rotate([0,0,angulo_cucharon]) cucharon();', '')
  + '\nmodule pista_web(lado) {' + between(scad, '    translate([0,0.412,lado*0.83]) {', '        for (x =') + '}'
  + '\nmodule zapata_web() {' + between(scad, 'rotate([0,0,p.z]) {', '                }').replace('tonos_zapata[i%3]', 'tonos_zapata[0]') + '}'
  + '\n' + Object.values(parts).map((body, i) =>
    'translate([' + (i + 1) * 10 + ',0,0]) { '
    + 'base_principal = [0.697,0.29,0.743]; x_vastago = extender_x(0.68); '
    + 'base_secundaria = [extender_x(0.814),0.711,0.202]; ' + body + ' }').join('\n');

function parseCSG(data) {
  const root = { children: [] };
  const stack = [root];
  for (const line of data.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === '}') { stack.pop(); continue; }
    const match = /^(\w+)\((.*)\)\s*([{;])$/.exec(trimmed);
    if (!match) throw new Error('Formato CSG inesperado: ' + trimmed.slice(0, 80));
    const [, type, args, end] = match;
    const node = { type, args, children: [] };
    stack.at(-1).children.push(node);
    if (end === '{') stack.push(node);
  }
  if (stack.length !== 1) throw new Error('CSG incompleto');
  return root.children;
}

const option = (args, name) => Number(new RegExp('(?:^|[, ])' + name + ' = (-?[0-9.eE+-]+)').exec(args)?.[1]);
const vectors = (args, field, end) => JSON.parse(between(args, field + ' = ', end));

function geometry(node) {
  const { type, args } = node;
  if (type === 'cylinder') {
    const height = option(args, 'h');
    const shape = new CylinderGeometry(option(args, 'r2'), option(args, 'r1'), height,
      Math.min(32, option(args, '\\$fn')));
    shape.rotateX(Math.PI / 2);
    if (!args.includes('center = true')) shape.translate(0, 0, height / 2);
    return shape;
  }
  if (type === 'sphere') return new SphereGeometry(option(args, 'r'), 24, 16);
  if (type === 'linear_extrude') {
    const polygon = node.children[0];
    if (polygon.type !== 'polygon') throw new Error('La extrusión requiere un polígono.');
    const points = vectors(polygon.args, 'points', ', paths');
    const height = option(args, 'height');
    const shape = new ExtrudeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))),
      { depth: height, bevelEnabled: false });
    if (args.includes('center = true')) shape.translate(0, 0, -height / 2);
    return shape;
  }
  return null;
}

function triangulate(args) {
  const points = vectors(args, 'points', ', faces');
  const faces = vectors(args, 'faces', ', convexity');
  return faces.flatMap(face => {
    if (face.length === 3) return [face.slice().reverse().map(i => points[i])];
    const xy = face.map(i => new Vector2(...points[i]));
    const reversed = ShapeUtils.area(xy) > 0;
    return ShapeUtils.triangulateShape(xy, []).map(triangle => {
      const winding = ShapeUtils.area(triangle.map(index => xy[index])) < 0;
      return (winding === reversed ? triangle : triangle.slice().reverse()).map(index => points[face[index]]);
    });
  });
}

function collect(node, matrix, tint, out) {
  if (node.type === 'multmatrix') matrix = matrix.clone().multiply(new Matrix4().set(...JSON.parse(node.args).flat()));
  if (node.type === 'color') tint = new Color().setRGB(...JSON.parse(node.args).slice(0, 3), SRGBColorSpace);
  const shape = geometry(node);
  if (shape || node.type === 'polyhedron') {
    const samples = shape ? shape.index ? shape.toNonIndexed() : shape : null;
    const triangles = samples ? null : triangulate(node.args);
    const attributes = samples?.attributes;
    const count = samples ? attributes.position.count : triangles.length * 3;
    const e = matrix.elements;
    const orientation = matrix.determinant() < 0;
    for (let i = 0; i < count; i += 3) {
      const points = (orientation ? [0, 2, 1] : [0, 1, 2]).map(j => {
        const [x, y, z] = samples ? attributes.position.array.subarray((i + j) * 3, (i + j + 1) * 3)
          : triangles[i / 3][j];
        return [e[0]*x+e[4]*y+e[8]*z+e[12], e[1]*x+e[5]*y+e[9]*z+e[13], e[2]*x+e[6]*y+e[10]*z+e[14]];
      });
      const [a, b, c] = points;
      const u = b.map((x, j) => x - a[j]);
      const v = c.map((x, j) => x - a[j]);
      const cross = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
      const length = Math.hypot(...cross);
      if (length < 1e-10) continue;
      for (const point of points) {
        out.positions.push(...point);
        out.normals.push(...cross.map(x => x / length));
        out.colors.push(...[tint.r, tint.g, tint.b, 1].map(x => Math.round(x * 255)));
      }
    }
    return;
  }
  if (!['multmatrix', 'color', 'group', 'union'].includes(node.type)) throw new Error('CSG no admitido: ' + node.type);
  for (const child of node.children) collect(child, matrix, tint, out);
}

function writeGLB(trees) {
  const gltf = { asset: { version: '2.0', generator: 'OpenSCAD · Terra' }, scene: 0,
    scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [],
    buffers: [], materials: [{ name: 'Acabados de la maqueta', pbrMetallicRoughness: { metallicFactor: 0.12, roughnessFactor: 0.65 } }] };
  const buffers = [];
  let offset = 0;
  function attach(array, type, componentType, min, max) {
    const index = gltf.accessors.length;
    gltf.accessors.push({ bufferView: index, componentType, type,
      count: array.length / (type === 'VEC4' ? 4 : 3),
      ...(min ? { min, max } : {}), ...(componentType === 5121 ? { normalized: true } : {}) });
    gltf.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: array.byteLength, target: 34962 });
    buffers.push(Buffer.from(array.buffer));
    offset += array.byteLength;
    return index;
  }
  for (const [index, name] of Object.keys(parts).entries()) {
    const out = { positions: [], normals: [], colors: [] };
    for (const child of trees[index].children) collect(child, new Matrix4(), new Color(0x46545e), out);
    if (!out.positions.length || !out.positions.every(Number.isFinite)) throw new Error('Pieza sin geometría: ' + name);
    const positions = new Float32Array(out.positions);
    const min = [Infinity, Infinity, Infinity], max = min.map(() => -Infinity);
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis], positions[i]); max[axis] = Math.max(max[axis], positions[i]);
    }
    const attributes = { POSITION: attach(positions, 'VEC3', 5126, min, max),
      NORMAL: attach(new Float32Array(out.normals), 'VEC3', 5126),
      COLOR_0: attach(new Uint8Array(out.colors), 'VEC4', 5121) };
    gltf.meshes.push({ name, primitives: [{ attributes, material: 0 }] });
    gltf.nodes.push({ name, mesh: index });
    gltf.scenes[0].nodes.push(index);
  }
  gltf.buffers.push({ byteLength: offset });
  const json = Buffer.from(JSON.stringify(gltf), 'utf8');
  const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const chunk = (length, type) => {
    const out = Buffer.alloc(8);
    out.writeUInt32LE(length, 0); out.writeUInt32LE(type, 4);
    return out;
  };
  const binary = Buffer.concat(buffers, offset);
  const header = Buffer.alloc(12);
  header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + padded.length + binary.length, 8);
  writeFileSync(target, Buffer.concat([header, chunk(padded.length, 0x4e4f534a), padded,
    chunk(binary.length, 0x004e4942), binary]));
  console.log('GLB · ' + Object.keys(parts).length + ' piezas · ' + (binary.length / 1e6).toFixed(2) + ' MB de malla');
}

const scratch = mkdtempSync(join(tmpdir(), 'terra-scad-'));
const input = join(scratch, 'parts.scad');
const output = join(scratch, 'parts.csg');
try {
  writeFileSync(input, compilation);
  const command = process.argv[2] ?? 'openscad';
  const diagnostics = execFileSync(command, ['-o', output, input], { encoding: 'utf8' });
  if (diagnostics) console.log(diagnostics.trim());
  const trees = parseCSG(readFileSync(output, 'utf8'));
  if (trees.length !== Object.keys(parts).length) throw new Error('Número inesperado de piezas en OpenSCAD.');
  writeGLB(trees);
} finally {
  rmSync(input, { force: true });
  rmSync(output, { force: true });
  rmdirSync(scratch);
}
