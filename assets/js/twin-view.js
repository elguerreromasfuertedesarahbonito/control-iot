import { TWIN_UNIT } from './twin-motion.js';
import { TwinSync } from './twin-sync.js';

export function createTwinView({ simulation, onStop }) {
  const panel = document.getElementById('twin-view');
  const stage = document.getElementById('twin-stage');
  const status = document.getElementById('twin-status');
  const main = document.getElementById('main-content');
  const dialog = document.getElementById('chat-dialog');
  const motionDialog = document.getElementById('motion-dialog');
  const stop = document.getElementById('twin-stop');
  const motionStop = document.getElementById('motion-stop');
  const viewLabel = document.getElementById('twin-pose');
  const last = document.getElementById('twin-command');
  const latency = document.getElementById('twin-latency');
  const mode = document.getElementById('twin-mode');
  const accessories = document.getElementById('twin-accessories');
  let route = 'control';
  let renderView = null;
  let disposed = false;
  let started = false;
  let paintNeeded = true;

  function describe() {
    const { command, ready, vehicle, online, motion } = sync;
    viewLabel.textContent = vehicle && vehicle !== TWIN_UNIT ? 'Modelo de la unidad 01'
      : ready ? 'Pose estimada por WSS' : online ? 'Esperando el estado inicial' : 'Pose sin verificar';
    mode.textContent = simulation ? 'Prueba local' : command?.mode ?? 'Observación';
    last.textContent = command ? command.label + ' · ' + command.code : 'Sin órdenes';
    latency.textContent = sync.latency === null ? '—' : sync.latency + ' ms';
    panel.dataset.command = command?.code ?? '';
    panel.dataset.motion = motion.active ? 'active' : 'idle';
    const toggle = value => value === null ? '—' : value ? 'ON*' : 'OFF*';
    accessories.textContent = 'Luz ' + toggle(motion.pose.light) + ' · Sonido ' + toggle(motion.pose.sound);
    paintNeeded = true;
  }
  const sync = new TwinSync({ onChange: describe });

  function dock() {
    const slot = document.getElementById(dialog.open ? 'twin-chat-slot' : motionDialog.open ? 'twin-motion-slot'
      : route === 'monitoreo' ? 'twin-monitor-slot' : 'twin-control-slot');
    panel.hidden = !dialog.open && !motionDialog.open && route === 'administracion';
    if (panel.parentElement !== slot) slot.append(panel);
    main.classList.toggle('twin-docked', !dialog.open && !motionDialog.open && !panel.hidden);
    paintNeeded = true;
    if (!started && !panel.hidden) { started = true; void init(); }
  }

  async function init() {
    try {
      const [THREE, { OrbitControls }, { loadTwin }] = await Promise.all([
        import('../vendor/three/three.module.js'),
        import('../vendor/three/controls/OrbitControls.js'),
        import('./twin-model.js'),
      ]);
      if (disposed) return;
      const renderer = new THREE.WebGLRenderer({ alpha: false, antialias: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.27;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.domElement.setAttribute('aria-label', 'Modelo 3D articulado de la excavadora');
      renderer.domElement.setAttribute('role', 'img');
      renderer.domElement.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        status.textContent = 'La vista 3D se interrumpió.';
        status.hidden = false;
      });
      renderer.domElement.addEventListener('webglcontextrestored', () => {
        status.hidden = true;
        paintNeeded = true;
      });
      stage.prepend(renderer.domElement);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x1c292b);
      scene.fog = new THREE.Fog(0x1c292b, 0.35, 0.75);
      const camera = new THREE.PerspectiveCamera(38, 1, 0.004, 2);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.16;
      controls.enablePan = false;
      controls.minDistance = 0.055;
      controls.maxDistance = 0.46;
      controls.maxPolarAngle = Math.PI * 0.49;
      const target = new THREE.Vector3(), offset = new THREE.Vector3();
      const light = new THREE.DirectionalLight(0xffefd4, 2.7);
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      Object.assign(light.shadow.camera, { left: -0.13, right: 0.13, top: 0.13, bottom: -0.13, near: 0.009, far: 0.55 });
      light.shadow.normalBias = 0.0006;
      light.shadow.bias = -0.00012;
      light.shadow.camera.updateProjectionMatrix();
      scene.add(light, light.target, new THREE.HemisphereLight(0xdaefef, 0x556a71, 2));
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
        new THREE.MeshStandardMaterial({ color: 0x354748, roughness: 0.91 }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.0001;
      floor.receiveShadow = true;
      const grid = new THREE.GridHelper(1, 40, 0x708486, 0x495d60);
      grid.material.transparent = true;
      grid.material.opacity = 0.44;
      scene.add(floor, grid);
      let model = null, raf = 0;
      const resize = new ResizeObserver(() => {
        if (stage.clientWidth && stage.clientHeight) {
          const aspect = stage.clientWidth / stage.clientHeight;
          const scale = frameScale(aspect) / frameScale(camera.aspect);
          offset.subVectors(camera.position, controls.target).multiplyScalar(scale);
          camera.position.copy(controls.target).add(offset);
          camera.aspect = aspect;
          camera.updateProjectionMatrix();
          renderer.setSize(stage.clientWidth, stage.clientHeight, false);
          paintNeeded = true;
        }
      });
      resize.observe(stage);
      function frameScale(aspect) { return Math.max(0.82, Math.min(2.4, 1.05 / aspect)); }
      function resetCamera() {
        const { x, z } = sync.motion.pose;
        const distance = frameScale(camera.aspect);
        controls.target.set(x + 0.015, 0.031, z);
        camera.position.set(x + 0.131 * distance, 0.031 + 0.077 * distance, z - 0.132 * distance);
        controls.update();
        paintNeeded = true;
      }
      resetCamera();
      renderView = {
        resetCamera,
        zoom(value) {
          offset.subVectors(camera.position, controls.target);
          offset.setLength(Math.max(controls.minDistance, Math.min(controls.maxDistance, offset.length() * value)));
          camera.position.copy(controls.target).add(offset);
          controls.update();
          paintNeeded = true;
        },
        dispose() {
          cancelAnimationFrame(raf);
          controls.dispose(); resize.disconnect(); model?.dispose();
          floor.geometry.dispose(); floor.material.dispose(); grid.geometry.dispose(); grid.material.dispose();
          light.dispose(); renderer.dispose(); renderer.domElement.remove();
        },
      };
      model = await loadTwin();
      if (disposed) { model.dispose(); return; }
      scene.add(model.root);
      panel.dataset.model = 'ready';
      status.hidden = true;
      resetCamera();
      function frame(now) {
        if (disposed) return;
        raf = requestAnimationFrame(frame);
        const wasMoving = Boolean(sync.motion.active);
        const moved = sync.motion.advance(now);
        if (wasMoving && !sync.motion.active) describe();
        if (panel.hidden || !stage.clientWidth) return;
        const pose = sync.motion.pose;
        if (moved || paintNeeded) {
          model.update(pose);
          target.set(pose.x + 0.015, 0.031, pose.z);
          camera.position.add(offset.subVectors(target, controls.target));
          controls.target.copy(target);
          light.position.set(pose.x + 0.14, 0.20, pose.z - 0.10);
          light.target.position.set(pose.x, 0.02, pose.z);
          floor.position.set(pose.x, -0.0001, pose.z);
          grid.position.set(Math.round(pose.x / 0.025) * 0.025, 0, Math.round(pose.z / 0.025) * 0.025);
        }
        if (controls.update() || moved || paintNeeded) {
          renderer.render(scene, camera);
          paintNeeded = false;
          sync.rendered(performance.now());
        }
      }
      raf = requestAnimationFrame(frame);
    } catch {
      renderView?.dispose();
      renderView = null;
      status.hidden = false;
      status.textContent = 'El visor no pudo cargar el modelo 3D. Comprueba que tu navegador admita WebGL.';
      panel.dataset.model = 'error';
    }
  }

  const full = document.getElementById('twin-fullscreen');
  full.hidden = typeof panel.requestFullscreen !== 'function' || !document.fullscreenEnabled;
  full.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === panel) await document.exitFullscreen();
      else await panel.requestFullscreen();
    } catch { /* Algunos navegadores móviles restringen pantalla completa. */ }
  });
  document.getElementById('twin-reset').addEventListener('click', () => renderView?.resetCamera());
  document.getElementById('twin-near').addEventListener('click', () => renderView?.zoom(0.82));
  document.getElementById('twin-far').addEventListener('click', () => renderView?.zoom(1.22));
  const requestStop = () => { sync.localStop(); onStop(); };
  stop.addEventListener('click', requestStop);
  motionStop.addEventListener('click', requestStop);
  const changes = new MutationObserver(dock);
  changes.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  changes.observe(motionDialog, { attributes: true, attributeFilter: ['open'] });
  const hide = () => { if (document.hidden) sync.localStop(); };
  document.addEventListener('visibilitychange', hide);
  describe();
  dock();
  return {
    sync,
    place(value) { route = value; dock(); },
    setPermission(value) {
      stop.disabled = !value;
      motionStop.disabled = !value;
    },
    destroy() {
      disposed = true; changes.disconnect(); sync.setOnline(false);
      renderView?.dispose(); document.removeEventListener('visibilitychange', hide);
    },
  };
}
