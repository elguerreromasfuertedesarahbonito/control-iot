import { createCamera } from './camera.js';
import { createHandTracker } from './hand-tracker.js';
import { GestureControl } from './gesture-control.js';
import { drawHands, setReadout, showSensors } from './motion-readout.js';
import { createSensorManager } from './sensor-manager.js';
import { calibrateAngles, createOrientationEngine } from './orientation-engine.js';
import { createShakeEngine, createVerticalEstimator } from './shake-engine.js';
import { TWIN_COMMANDS } from '../twin-motion.js';

const CODES = new Map([
  ['AVANZAR', 1], ['RETROCEDER', 2], ['GIRAR_IZQUIERDA', 3], ['GIRAR_DERECHA', 4],
  ['SUBIR_BRAZO', 5], ['BAJAR_BRAZO', 6], ['ABRIR_PALA', 7], ['CERRAR_PALA', 8],
]);
const label = command => command === 'LUZ' ? 'Alternar luz' : TWIN_COMMANDS.get(CODES.get(command))?.label ?? '—';
const readingLabels = {
  lost: 'Seguimiento perdido', uncalibrated: 'Calibración automática', ambiguous: 'Gesto ambiguo', neutral: 'Neutral',
};

export function createMotionInputs({ control }) {
  const $ = id => document.getElementById(id);
  const dialog = $('motion-dialog'), video = $('motion-video'), hold = $('motion-hold');
  const preview = $('motion-preview'), landmarks = $('motion-landmarks'), sensorPanel = $('motion-readings');
  const portrait = matchMedia('(orientation: portrait)');
  const orientation = createOrientationEngine();
  const shake = createShakeEngine(), estimator = createVerticalEstimator();
  const events = new AbortController();
  const listen = (node, name, f) => node.addEventListener(name, f, { signal: events.signal });
  const message = value => setReadout($('motion-status'), value);
  let source = null, running = false, busy = false, generation = 0;
  let tracker = null, lastFrame = -1, at = -Infinity, hands = [];
  let angle = null, motion = null, motionAt = -Infinity, angleFrames = [];
  let calibrated = null, reading = null, held = false, neutralReady = false;
  let candidate = null, since = 0, active = null, pulseUntil = 0, shaking = false, vertical = null;

  const gestures = new GestureControl({
    move: command => control.moveAlternate(CODES.get(command)),
    release: () => control.releaseAlternate(),
    stop: () => { void control.stop(); },
    toggleLight: () => control.toggleAlternateLight(),
  });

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
    $('motion-calibrate').hidden = source !== 'sensors';
    $('motion-calibrate').disabled = !running || held;
    hold.hidden = source !== 'sensors';
    hold.disabled = !held && (!calibrated || !running || !control.alternateReady());
    hold.setAttribute('aria-pressed', String(held));
    hold.textContent = held ? 'Suelta para detener' : 'Mantén pulsado para mover';
    preview.hidden = source !== 'camera' || !running;
    sensorPanel.hidden = source !== 'sensors' || !running;
    $('motion-live').hidden = !running;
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
    gestures.reset();
    source = null; running = busy = false;
    camera.stop(); sensor.stop(); tracker?.close(); tracker = null;
    calibrated = reading = angle = motion = vertical = null;
    lastFrame = -1; at = motionAt = -Infinity; hands = []; angleFrames = [];
    landmarks.width = landmarks.height = 0;
    orientation.reset(); estimator.reset();
    $('motion-help').textContent = 'Selecciona cámara o sensores del teléfono.';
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
        $('motion-help').textContent = 'Muestra ambas palmas para calibrar. Mano izquierda: orugas. Índice derecho: brazo. Pinza derecha: cabina. Índice y meñique derechos extendidos: luz. Cierra ambos puños para detener.';
      } else {
        if (!await sensor.start() || epoch !== generation) return;
        $('motion-help').textContent = 'Teléfono vertical. Inclina para las orugas, apunta a un lado para la cabina y sacude arriba o abajo para el brazo.';
      }
      running = true;
      at = performance.now();
      message(kind === 'camera' ? 'Muestra ambas palmas frente a la cámara.' : 'Colócate en posición neutral y pulsa Calibrar.');
    } catch (error) {
      if (epoch === generation) closeSource(error.message);
    } finally {
      if (epoch === generation) { busy = false; render(); }
    }
  }

  function calibrate() {
    if (!running || held || source !== 'sensors') return;
    calibrated = portrait.matches && calibrateAngles(angleFrames.filter(sample => performance.now() - sample.at <= 800));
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
    if (now - since < (code === 7 || code === 8 ? 180 : 250)) return;
    if (neutral) neutralReady = true;
    else if (neutralReady && active !== code) send(code);
  }
  function send(code) {
    if (!control.moveAlternate(code)) { disarm('Control no disponible. Comprueba la reserva y WSS.'); return false; }
    active = code;
    message('Orden solicitada. Suelta para detener.');
    return true;
  }

  function sampleCamera(now) {
    const available = control.alternateReady() && document.hasFocus();
    if (!available && gestures.calibration) gestures.pause();
    gestures.tick(now);
    if (video.readyState >= 2 && video.currentTime !== lastFrame) {
      lastFrame = video.currentTime; at = now;
      try { hands = tracker.detect(video, now); }
      catch { closeSource('La cámara dejó de entregar lecturas.'); return; }
    } else if (now - at > 240 && at !== -Infinity) {
      hands = [];
      at = -Infinity;
    } else return;
    message(gestures.sample(hands, now, { aspectRatio: video.videoWidth / video.videoHeight || 1, mirror: true }, available));
    const detected = gestures.reading;
    setReadout($('motion-count'), hands.length + ' / 2 manos');
    setReadout($('motion-candidate'), detected.command === 'DETENER' ? 'Detener'
      : detected.command ? label(detected.command)
        : detected.reason === 'conflict' ? 'Gestos incompatibles' : readingLabels[detected.kind] ?? 'En espera');
    drawHands(landmarks, video, hands, gestures.calibration);
  }

  function sampleSensors(now) {
    if (held && !control.alternateReady()) disarm('Se perdió la autorización o la conexión. Rearma manualmente.');
    const fresh = portrait.matches && angle && now - angle.at <= 300;
    const freshMotion = motion && now - motion.at <= 300 ? motion : null;
    reading = fresh && calibrated ? orientation.update(angle, calibrated) ?? reading : null;
    if (!fresh || !freshMotion) vertical = null;
    if (held && shaking && (!fresh || !freshMotion)) {
      disarm('Se perdió la aceleración durante la sacudida.');
    }
    if (fresh && freshMotion && freshMotion.at > motionAt) {
      motionAt = freshMotion.at;
      vertical = estimator.update(freshMotion, angle, calibrated && reading?.kind === 'neutral' && !held);
      if (calibrated) {
        const gesture = shake.update(held ? vertical : null, motionAt);
        if (gesture?.kind === 'onset') {
          if (active !== null || reading?.kind !== 'neutral') { disarm('Inclinación y sacudida en conflicto.'); return; }
          shaking = true;
        } else if (gesture?.kind === 'pulse' || gesture?.kind === 'aborted') {
          shaking = false;
          if (gesture.kind === 'pulse' && neutralReady && send(CODES.get(gesture.command))) pulseUntil = now + 500;
        }
      }
    }
    setReadout($('motion-count'), !portrait.matches ? 'Gira el teléfono a vertical' : fresh ? 'Sensores en vivo' : 'Sin datos de orientación');
    setReadout($('motion-candidate'), pulseUntil ? TWIN_COMMANDS.get(active).label
      : shaking ? 'Detectando sacudida' : reading?.kind === 'conflict' ? 'Inclinaciones incompatibles'
        : reading?.command ? label(reading.command) : fresh && !calibrated ? 'Pendiente de calibrar'
          : reading?.kind === 'neutral' ? 'Neutral' : '—');
    showSensors(sensorPanel, fresh ? angle : null, freshMotion, reading?.delta, vertical);
    if (held) use(reading, now);
  }

  function sample(now) {
    if (!dialog.open || !running || document.hidden) return;
    if (source === 'camera') sampleCamera(now);
    else sampleSensors(now);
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
  listen(window, 'blur', () => {
    if (source === 'camera') gestures.pause();
    if (held) disarm('Control desarmado.');
  });
  listen(document, 'visibilitychange', () => {
    if (document.hidden && source) closeSource('Entrada desactivada al ocultar la página.');
  });
  listen(portrait, 'change', () => {
    if (source !== 'sensors') return;
    calibrated = reading = null; angleFrames = [];
    orientation.reset(); estimator.reset();
    disarm('Vuelve a vertical y calibra de nuevo.');
  });
  const timer = setInterval(() => sample(performance.now()), 50);
  return {
    disarm() {
      if (source === 'camera') {
        message('DETENER solicitado. Retira una mano del encuadre para rearmar.');
        return gestures.pause(true);
      }
      return disarm('DETENER solicitado.');
    },
    destroy() { events.abort(); clearInterval(timer); closeSource(); },
  };
}
