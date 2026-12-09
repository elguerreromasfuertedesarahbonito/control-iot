import { createCamera } from './camera.js';
import { createHandTracker } from './hand-tracker.js';
import { calibrateNeutral, classifyGesture } from './gesture-engine.js';
import { createSensorManager } from './sensor-manager.js';
import { calibrateAngles, createOrientationEngine } from './orientation-engine.js';
import { createShakeEngine, createVerticalEstimator } from './shake-engine.js';
import { TWIN_COMMANDS } from '../twin-motion.js';

const CODES = new Map([
  ['AVANZAR', 1], ['RETROCEDER', 2], ['GIRAR_IZQUIERDA', 3], ['GIRAR_DERECHA', 4],
  ['SUBIR_BRAZO', 5], ['BAJAR_BRAZO', 6], ['ABRIR_PALA', 7], ['CERRAR_PALA', 8],
]);

export function createMotionInputs({ control }) {
  const $ = id => document.getElementById(id);
  const dialog = $('motion-dialog'), video = $('motion-video'), hold = $('motion-hold');
  const portrait = matchMedia('(orientation: portrait)');
  const orientation = createOrientationEngine();
  const shake = createShakeEngine(), estimator = createVerticalEstimator();
  const events = new AbortController();
  const listen = (node, name, f) => node.addEventListener(name, f, { signal: events.signal });
  const message = value => { if ($('motion-status').textContent !== value) $('motion-status').textContent = value; };
  let source = null, running = false, busy = false, generation = 0;
  let tracker = null, lastFrame = -1, at = -Infinity, hands = [], previous = null;
  let angle = null, motion = null, motionAt = -Infinity, angleFrames = [];
  let calibrated = null, reading = null, held = false, neutralReady = false;
  let candidate = null, since = 0, active = null, pulseUntil = 0, shaking = false;

  const camera = createCamera({ onEnded: () => closeSource('La cámara se desconectó.') });
  const sensor = createSensorManager({
    onOrientation(value) {
      angle = value;
      if (value) {
        angleFrames.push(value);
        if (angleFrames.length > 12) angleFrames.shift();
      } else {
        angleFrames = [];
        if (held) disarm('Lectura inválida. DETENER.');
      }
    },
    onMotion(value) { motion = value; },
  });

  function render() {
    $('motion-camera').disabled = busy || source === 'camera';
    $('motion-sensors').disabled = busy || source === 'sensors';
    $('motion-calibrate').disabled = !running || held;
    hold.disabled = !held && (!calibrated || !running || !control.alternateReady());
    hold.setAttribute('aria-pressed', String(held));
    hold.textContent = held ? 'Suelta para detener' : 'Mantén pulsado para mover';
    video.hidden = source !== 'camera' || !running;
  }

  function releaseMovement() {
    const released = active !== null && control.releaseAlternate();
    active = null;
    pulseUntil = 0;
    neutralReady = false;
    candidate = null;
    return released;
  }
  function disarm(reason) {
    held = false;
    const released = releaseMovement();
    shake.reset();
    shaking = false;
    if (reason) message(reason);
    render();
    return released;
  }
  function closeSource(reason) {
    ++generation;
    disarm(reason);
    source = null; running = busy = false;
    camera.stop(); sensor.stop(); tracker?.close(); tracker = null;
    calibrated = reading = previous = angle = motion = null;
    lastFrame = -1; at = motionAt = -Infinity; hands = []; angleFrames = [];
    orientation.reset(); estimator.reset();
    $('motion-help').textContent = 'Elige una entrada y calibra antes de mover.';
    render();
  }
  async function start(kind) {
    closeSource();
    const epoch = generation;
    source = kind; busy = true;
    render();
    message(kind === 'camera' ? 'Abriendo cámara y modelo de manos…' : 'Solicitando permisos de orientación…');
    try {
      if (kind === 'camera') {
        if (!await camera.start(video) || epoch !== generation) return;
        const loaded = await createHandTracker();
        if (epoch !== generation) { loaded.close(); return; }
        tracker = loaded;
        $('motion-help').textContent = 'Palmas abiertas para calibrar. Usa la mano izquierda para las orugas y el índice derecho para el brazo. La pinza derecha gira la cabina. Cierra ambos puños para detener.';
      } else {
        if (!await sensor.start() || epoch !== generation) return;
        $('motion-help').textContent = 'Teléfono vertical. Inclina para las orugas, apunta a un lado para la cabina y sacude arriba o abajo para el brazo.';
      }
      running = true;
      at = performance.now();
      message('Colócate en posición neutral y pulsa Calibrar.');
    } catch (error) {
      if (epoch === generation) closeSource(error.message);
    } finally {
      if (epoch === generation) { busy = false; render(); }
    }
  }

  function calibrate() {
    if (!running || held) return;
    const aspectRatio = video.videoWidth / video.videoHeight || 1;
    calibrated = source === 'camera' ? calibrateNeutral(hands, { aspectRatio, mirror: true })
      : portrait.matches && calibrateAngles(angleFrames.filter(sample => performance.now() - sample.at <= 800));
    reading = null;
    orientation.reset(); estimator.reset();
    message(calibrated ? 'Posición neutral calibrada.' : 'Calibración pendiente. Mantén la posición estable.');
    render();
  }

  function use(reading, now) {
    const code = CODES.get(reading?.command);
    const neutral = reading?.kind === 'neutral';
    if (reading?.command === 'DETENER' || reading?.reason === 'conflict') {
      disarm('DETENER por gesto o por conflicto.');
      return;
    }
    const next = neutral ? 0 : code ?? -1;
    if (next !== candidate) { candidate = next; since = now; }
    if (pulseUntil) {
      if (now >= pulseUntil || next === -1) releaseMovement();
      return;
    }
    if (shaking) return;
    if (next === -1) {
      if (now - since >= 200) disarm('Se perdió el gesto. Mantén pulsado para rearmar.');
      return;
    }
    if (active !== null && active !== code) {
      releaseMovement();
      return;
    }
    if (now - since < (source === 'sensors' && (code === 7 || code === 8) ? 180 : 250)) return;
    if (neutral) neutralReady = true;
    else if (neutralReady && active !== code) send(code);
  }
  function send(code) {
    if (!control.moveAlternate(code)) { disarm('Control no disponible. Comprueba la reserva y WSS.'); return false; }
    active = code;
    message(TWIN_COMMANDS.get(code).label);
    return true;
  }

  function sample(now) {
    if (!dialog.open || !running) return;
    if (held && !control.alternateReady()) disarm('Se perdió la autorización o la conexión. Rearma manualmente.');
    if (source === 'camera') {
      if (video.readyState >= 2 && video.currentTime !== lastFrame) {
        lastFrame = video.currentTime; at = now;
        try {
          hands = tracker.detect(video, now);
          reading = classifyGesture(hands, calibrated, previous, { aspectRatio: video.videoWidth / video.videoHeight, mirror: true });
          previous = reading.command;
          $('motion-reading').textContent = hands.length + ' / 2 manos';
        } catch { closeSource('La cámara dejó de entregar lecturas.'); return; }
      }
      if (now - at > 240) reading = null;
    } else {
      const fresh = portrait.matches && angle && now - angle.at <= 300;
      $('motion-reading').textContent = fresh
        ? [angle.alpha, angle.beta, angle.gamma].map(value => Math.round(value) + '°').join(' / ') : 'Sin lecturas válidas';
      reading = fresh && calibrated ? orientation.update(angle, calibrated) ?? reading : null;
      if (held && shaking && (!fresh || !motion || now - motion.at > 300)) {
        disarm('Se perdió la aceleración durante la sacudida.'); return;
      }
      if (fresh && calibrated && motion && now - motion.at <= 300 && motion.at > motionAt) {
        motionAt = motion.at;
        const vertical = estimator.update(motion, angle, reading?.kind === 'neutral' && !held);
        const gesture = shake.update(held ? vertical : null, motion.at);
        if (gesture?.kind === 'onset') {
          if (active !== null || reading?.kind !== 'neutral') { disarm('Inclinación y sacudida en conflicto.'); return; }
          shaking = true;
        } else if (gesture?.kind === 'pulse' || gesture?.kind === 'aborted') {
          shaking = false;
          if (gesture.kind === 'pulse' && neutralReady && send(CODES.get(gesture.command))) pulseUntil = now + 500;
        }
      }
    }
    if (held) use(reading, now);
    render();
  }

  function engage() {
    if (held || hold.disabled || document.hidden) return;
    held = true; neutralReady = false; candidate = null;
    message('Vuelve a neutral antes del primer movimiento.');
    render();
  }
  listen($('open-motion-inputs'), 'click', async () => {
    try {
      await control.beforeSwitch();
      control.enableAlternate(true);
      dialog.showModal();
      message('Elige cámara o sensores. La reserva de control debe estar vigente para enviar órdenes.');
      render();
    } catch { control.enableAlternate(false); }
  });
  listen(dialog, 'close', () => { closeSource(); control.enableAlternate(false); });
  listen($('motion-camera'), 'click', () => void start('camera'));
  listen($('motion-sensors'), 'click', () => void start('sensors'));
  listen($('motion-calibrate'), 'click', calibrate);
  listen(hold, 'pointerdown', event => {
    if (event.button !== 0) return;
    hold.setPointerCapture(event.pointerId);
    engage();
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(hold, name, () => { if (held) disarm('Habilitación liberada.'); });
  }
  listen(hold, 'keydown', event => {
    if (![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) engage();
  });
  listen(window, 'keyup', event => { if (held && [' ', 'Enter'].includes(event.key)) disarm('Habilitación liberada.'); });
  listen(window, 'blur', () => { if (held) disarm('Control desarmado.'); });
  listen(document, 'visibilitychange', () => { if (document.hidden && running) closeSource('Entrada desactivada al ocultar la página.'); });
  listen(portrait, 'change', () => {
    if (source !== 'sensors') return;
    calibrated = reading = null; angleFrames = [];
    orientation.reset(); estimator.reset();
    disarm('Vuelve a vertical y calibra de nuevo.');
  });
  const timer = setInterval(() => sample(performance.now()), 50);
  return {
    disarm() { return disarm('DETENER solicitado.'); },
    destroy() { events.abort(); clearInterval(timer); closeSource(); },
  };
}
