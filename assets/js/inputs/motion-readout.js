import { anatomicalHand } from './gesture-engine.js';
import { validVector } from './shake-engine.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export function drawHands(canvas, video, hands, calibration) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (!video.videoWidth || !video.videoHeight || !width || !height) return;
  const fit = Math.min(width / video.videoWidth, height / video.videoHeight);
  const sourceWidth = video.videoWidth * fit, sourceHeight = video.videoHeight * fit;
  const insetX = (width - sourceWidth) / 2, insetY = (height - sourceHeight) / 2;
  const point = ({ x, y }) => [insetX + (1 - x) * sourceWidth, insetY + y * sourceHeight];
  for (const { hand, landmarks } of hands) {
    if (!landmarks.every(mark => Number.isFinite(mark?.x) && Number.isFinite(mark?.y))) continue;
    const left = anatomicalHand(hand, calibration) === 'Left';
    ctx.fillStyle = ctx.strokeStyle = left ? '#aef189' : '#83c9ff';
    ctx.lineWidth = 2 * ratio;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(...point(landmarks[a]));
      ctx.lineTo(...point(landmarks[b]));
    }
    ctx.stroke();
    ctx.beginPath();
    for (const mark of landmarks) {
      const [x, y] = point(mark);
      ctx.moveTo(x + 2.5 * ratio, y);
      ctx.arc(x, y, 2.5 * ratio, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}

const numbers = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const format = (value, unit = '') => Number.isFinite(value) ? numbers.format(value) + unit : '—';

export function setReadout(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

export function showSensors(panel, angle, motion, delta, vertical) {
  const acceleration = motion?.acceleration;
  const gravity = motion?.gravity;
  const linear = validVector(acceleration);
  const vector = linear ? acceleration : validVector(gravity) ? gravity : null;
  for (const datum of panel.querySelectorAll('[data-angle]')) setReadout(datum, format(angle?.[datum.dataset.angle], '°'));
  for (const datum of panel.querySelectorAll('[data-accel]')) setReadout(datum, format(vector?.[datum.dataset.accel]));
  const heading = panel.querySelector('[data-heading]');
  const phone = panel.querySelector('[data-phone]');
  heading.style.transform = 'rotate(' + (delta?.alpha ?? 0) + 'deg)';
  phone.style.transform = 'rotateX(' + (delta?.beta ?? 0) + 'deg) rotateY(' + (delta?.gamma ?? 0) + 'deg)';
  const note = vector ? (linear ? 'Aceleración lineal' : 'Aceleración con gravedad') + ' · m/s²' : 'Sin lectura de aceleración';
  setReadout(panel.querySelector('[data-motion-note]'), Number.isFinite(vertical) ? note + ' · Vertical ' + format(vertical) : note);
}
