// PULAU BERAPI — everything the eye sees: sky + volcano, the pseudo-3D
// road (grass, rumble, asphalt, curbs, forks, lava, boost pads), roadside
// sprites, rear-view cars with spinning wheels and contact shadows, and the
// full HUD (position, lap, sector, timer, ribbon minimap, speed, gadget).
import { ROAD, SECTORS, LAP_THEMES, FIELD, PALETTE, GADGETS, FORKS } from './config.js';
import { clamp, lerp, formatTime, ordinal } from './random.js';

const W = FIELD.width;
const H = FIELD.height;
const VSEG = ROAD.segmentLength;

/** Project one segment end. Returns screen coords or null when behind us. */
function projectEnd(wx, wy, wz, camX, camY, camZ) {
  const dz = wz - camZ;
  if (dz <= ROAD.cameraDepth) return null;
  const scale = ROAD.cameraDepth / dz;
  return {
    x: Math.round(W / 2 + scale * (wx - camX) * (W / 2)),
    y: Math.round(H / 2 - scale * (wy - camY) * (H / 2)),
    w: Math.round(scale * ROAD.roadWidth * (W / 2)),
    scale,
  };
}

function poly(ctx, points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');

  function drawSky(theme, time, curveTotal, inTunnel) {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    if (inTunnel) {
      g.addColorStop(0, '#160d08');
      g.addColorStop(1, '#2e1a10');
    } else {
      g.addColorStop(0, theme.skyTop);
      g.addColorStop(0.55, theme.skyMid);
      g.addColorStop(1, theme.skyBot);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H * 0.62);
    // Sun.
    if (!inTunnel) {
      const sx = W * 0.78 - curveTotal * 30;
      const sy = H * 0.14;
      const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 90);
      sg.addColorStop(0, 'rgba(255,244,200,0.95)');
      sg.addColorStop(0.35, 'rgba(255,220,130,0.55)');
      sg.addColorStop(1, 'rgba(255,220,130,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(sx - 100, sy - 100, 200, 200);
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(sx, sy, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    // Volcano silhouette on the horizon, parallaxed by the road's curve.
    const vx = W * 0.5 - curveTotal * 60;
    const base = H * 0.62;
    // Smaller far hill to the right for depth.
    ctx.fillStyle = inTunnel ? '#140c08' : '#6a4a40';
    ctx.beginPath();
    ctx.moveTo(vx + 360, base);
    ctx.lineTo(vx + 520, base - 120);
    ctx.lineTo(vx + 680, base - 120);
    ctx.lineTo(vx + 840, base);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = inTunnel ? '#1a0f0a' : '#5a4038';
    ctx.beginPath();
    ctx.moveTo(vx - 320, base);
    ctx.lineTo(vx - 50, base - 210);
    ctx.lineTo(vx + 50, base - 210);
    ctx.lineTo(vx + 320, base);
    ctx.closePath();
    ctx.fill();
    // Crater glow + smoke column.
    const glow = ctx.createRadialGradient(vx, base - 210, 4, vx, base - 210, 110);
    glow.addColorStop(0, `rgba(255,90,26,${0.85 * theme.glow})`);
    glow.addColorStop(1, 'rgba(255,90,26,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(vx - 120, base - 330, 240, 240);
    ctx.fillStyle = inTunnel ? 'rgba(120,90,80,0.5)' : 'rgba(90,80,80,0.55)';
    for (let i = 0; i < 4; i++) {
      const sy2 = base - 230 - i * 42 - ((time * 12 + i * 30) % 42);
      const sw = 46 + i * 26;
      ctx.beginPath();
      ctx.ellipse(vx + Math.sin(time * 0.4 + i) * 22, sy2, sw, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Clouds drifting.
    if (!inTunnel) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 5; i++) {
        const cx = ((i * 317 + time * 14) % (W + 260)) - 130;
        const cy = 46 + i * 34;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 64, 15, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 40, cy + 6, 44, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Draw one road segment's ground + asphalt. Returns the projected ends. */
  function renderSegment(seg, x1, y1, w1, x2, y2, w2, sector, fogA, lap, playerSeg) {
    const s = SECTORS[sector];
    // Ground strip across the whole screen.
    ctx.fillStyle = (seg.index % 2 === 0) ? s.ground : s.groundAlt;
    ctx.fillRect(0, y2, W, y1 - y2);
    const road = (seg.index % 2 === 0) ? s.road : s.roadAlt;
    const widthFactor = sector === 6 ? 0.8 : sector === 0 ? 1.15 : sector === 4 ? 0.9 : 1;
    const w1s = w1 * widthFactor;
    const w2s = w2 * widthFactor;

    if (seg.fork) {
      // Two strips with a gap: left [-1,-0.08], right [0.08,1].
      const gap = 0.08;
      drawStrip(x1, y1, w1s, x2, y2, w2s, -1, -gap, road, sector, seg, fogA);
      drawStrip(x1, y1, w1s, x2, y2, w2s, gap, 1, road, sector, seg, fogA);
      // Rock wall in the gap for the tunnel fork, sand for the beach fork.
      poly(ctx, [
        [x1 - w1s * gap, y1], [x1 + w1s * gap, y1],
        [x2 + w2s * gap, y2], [x2 - w2s * gap, y2],
      ], seg.fork.id === 'gua' ? '#241812' : '#c9a86a');
      // Divider posts down the middle of the gap.
      if (seg.index % 3 === 0) {
        ctx.fillStyle = '#f2c94c';
        ctx.fillRect(x1 - 2, y1 - 8, 4, 8);
      }
    } else {
      drawStrip(x1, y1, w1s, x2, y2, w2s, -1, 1, road, sector, seg, fogA);
    }

    // Start/finish chequered line.
    if (seg.index === 0) {
      drawCheckers(x1, y1, w1s, x2, y2, w2s);
    }
    // Lava crossing the road (lap 2+): glowing band + animated shimmer.
    if (seg.lavaCross && lap >= 2) {
      const t = Date.now() / 240;
      const pulse = 0.75 + 0.25 * Math.sin(t + seg.index);
      const lg = ctx.createLinearGradient(x1 - w1s, y1, x1 + w1s, y1);
      lg.addColorStop(0, `rgba(255,80,20,${0.9 * pulse})`);
      lg.addColorStop(0.5, `rgba(255,200,60,${0.95 * pulse})`);
      lg.addColorStop(1, `rgba(255,80,20,${0.9 * pulse})`);
      poly(ctx, [
        [x1 - w1s, y1], [x1 + w1s, y1],
        [x2 + w2s, y2], [x2 - w2s, y2],
      ], lg);
    }
    // Boost pad: gold chevrons pointing forward.
    if (seg.boostPad) {
      ctx.fillStyle = '#f2c94c';
      for (let k = -1; k <= 1; k++) {
        const cx = x1 + w1s * k * 0.45;
        const cy = y1 - (y1 - y2) * 0.5;
        poly(ctx, [[cx - 14, cy + 8], [cx, cy - 8], [cx + 14, cy + 8], [cx, cy + 2]], '#f2c94c');
      }
    }
    // Fog wash for distance.
    if (fogA > 0.01) {
      ctx.fillStyle = s.fog;
      ctx.globalAlpha = fogA;
      ctx.fillRect(0, y2, W, y1 - y2);
      ctx.globalAlpha = 1;
    }
    return { x1, y1, w1: w1s, x2, y2, w2: w2s };
  }

  function drawStrip(x1, y1, w1, x2, y2, w2, a, b, road, sector, seg, fogA) {
    const s = SECTORS[sector];
    const rumble = (seg.index % 2 === 0) ? s.rumbleA : s.rumbleB;
    // Rumble strips on both edges of this strip.
    poly(ctx, [
      [x1 + w1 * (a - 0.09), y1], [x1 + w1 * a, y1],
      [x2 + w2 * a, y2], [x2 + w2 * (a - 0.09), y2],
    ], rumble);
    poly(ctx, [
      [x1 + w1 * b, y1], [x1 + w1 * (b + 0.09), y1],
      [x2 + w2 * (b + 0.09), y2], [x2 + w2 * b, y2],
    ], rumble);
    // Asphalt.
    poly(ctx, [
      [x1 + w1 * a, y1], [x1 + w1 * b, y1],
      [x2 + w2 * b, y2], [x2 + w2 * a, y2],
    ], road);
    // White edge lines.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1, (y1 - y2) * 0.06);
    ctx.beginPath();
    ctx.moveTo(x1 + w1 * (a + 0.04), y1);
    ctx.lineTo(x2 + w2 * (a + 0.04), y2);
    ctx.moveTo(x1 + w1 * (b - 0.04), y1);
    ctx.lineTo(x2 + w2 * (b - 0.04), y2);
    ctx.stroke();
    // Centre dashes + red/white curb on hard curves.
    if (Math.abs(seg.curve) > 3.5) {
      const side = seg.curve > 0 ? b : a;
      const curb = (seg.index % 2 === 0) ? '#e5484d' : '#f5f5f5';
      poly(ctx, [
        [x1 + w1 * side, y1], [x1 + w1 * (side + (seg.curve > 0 ? 0.09 : -0.09)), y1],
        [x2 + w2 * (side + (seg.curve > 0 ? 0.09 : -0.09)), y2], [x2 + w2 * side, y2],
      ], curb);
    } else if (seg.index % 3 === 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = Math.max(1, (y1 - y2) * 0.08);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  function drawCheckers(x1, y1, w1, x2, y2, w2) {
    const cols = 10;
    for (let c = 0; c < cols; c++) {
      const a = -1 + (2 * c) / cols;
      const b = -1 + (2 * (c + 1)) / cols;
      poly(ctx, [
        [x1 + w1 * a, y1], [x1 + w1 * b, y1],
        [x2 + w2 * b, y2], [x2 + w2 * a, y2],
      ], c % 2 === 0 ? '#111111' : '#f5f5f5');
    }
  }

  /** Draw a roadside sprite at a projected segment. */
  function drawSprite(kind, sx, baseY, scale, variant, time, glow) {
    if (scale <= 0.004) return;
    const s = scale * 900; // sprite world height ~900 units
    ctx.save();
    ctx.translate(sx, baseY);
    switch (kind) {
      case 'palm': {
        const h = s * 1.5;
        ctx.strokeStyle = '#6b4a2a';
        ctx.lineWidth = Math.max(2, s * 0.09);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(s * 0.08, -h * 0.6, 0, -h);
        ctx.stroke();
        ctx.fillStyle = '#2f7a33';
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + Math.sin(time * 0.7 + variant) * 0.08;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * s * 0.42, -h + Math.sin(a) * s * 0.2, s * 0.45, s * 0.1, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#8a6a3a';
        ctx.beginPath();
        ctx.arc(-s * 0.08, -h * 0.82, s * 0.1, 0, Math.PI * 2);
        ctx.arc(s * 0.1, -h * 0.78, s * 0.09, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'bush': {
        ctx.fillStyle = '#2f6a2a';
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.25, s * 0.5, s * 0.3, 0, 0, Math.PI * 2);
        ctx.ellipse(-s * 0.3, -s * 0.15, s * 0.3, s * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3f8a35';
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.35, s * 0.3, s * 0.18, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'rock':
      case 'basalt': {
        ctx.fillStyle = kind === 'basalt' ? '#2b2b30' : '#5a5248';
        ctx.beginPath();
        ctx.moveTo(-s * 0.5, 0);
        ctx.lineTo(-s * 0.35, -s * 0.7);
        ctx.lineTo(s * 0.1, -s * 0.9);
        ctx.lineTo(s * 0.5, -s * 0.4);
        ctx.lineTo(s * 0.45, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.moveTo(-s * 0.35, -s * 0.7);
        ctx.lineTo(s * 0.1, -s * 0.9);
        ctx.lineTo(s * 0.2, -s * 0.5);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'crystal': {
        const pulse = 0.7 + 0.3 * Math.sin(time * 3 + variant);
        ctx.fillStyle = `rgba(255,${Math.floor(120 * pulse)},30,0.95)`;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.1);
        ctx.lineTo(s * 0.32, -s * 0.3);
        ctx.lineTo(0, 0);
        ctx.lineTo(-s * 0.32, -s * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,230,150,0.9)';
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.1);
        ctx.lineTo(s * 0.12, -s * 0.3);
        ctx.lineTo(-s * 0.12, -s * 0.3);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'torch': {
        ctx.strokeStyle = '#4a3220';
        ctx.lineWidth = Math.max(2, s * 0.07);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -s * 0.8);
        ctx.stroke();
        const fl = 0.8 + 0.25 * Math.sin(time * 9 + variant * 2);
        const fg = ctx.createRadialGradient(0, -s * 0.95, 2, 0, -s * 0.95, s * 0.55 * fl);
        fg.addColorStop(0, 'rgba(255,220,120,0.95)');
        fg.addColorStop(0.5, 'rgba(255,120,30,0.7)');
        fg.addColorStop(1, 'rgba(255,120,30,0)');
        ctx.fillStyle = fg;
        ctx.fillRect(-s * 0.6, -s * 1.6, s * 1.2, s * 1.3);
        ctx.fillStyle = '#ff9a2a';
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.95, s * 0.14, s * 0.26 * fl, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'house': {
        ctx.fillStyle = '#c9a06a';
        ctx.fillRect(-s * 0.55, -s * 0.7, s * 1.1, s * 0.7);
        ctx.fillStyle = '#a03a28';
        ctx.beginPath();
        ctx.moveTo(-s * 0.65, -s * 0.7);
        ctx.lineTo(0, -s * 1.15);
        ctx.lineTo(s * 0.65, -s * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffe9a8';
        ctx.fillRect(-s * 0.35, -s * 0.5, s * 0.2, s * 0.2);
        ctx.fillRect(s * 0.15, -s * 0.5, s * 0.2, s * 0.2);
        ctx.fillStyle = '#5a3a22';
        ctx.fillRect(-s * 0.09, -s * 0.32, s * 0.18, s * 0.32);
        break;
      }
      case 'kiosk': {
        ctx.fillStyle = '#7a4a2a';
        ctx.fillRect(-s * 0.5, -s * 0.55, s * 1.0, s * 0.55);
        ctx.fillStyle = '#e8491d';
        ctx.beginPath();
        ctx.moveTo(-s * 0.6, -s * 0.55);
        ctx.lineTo(s * 0.6, -s * 0.55);
        ctx.lineTo(s * 0.45, -s * 0.95);
        ctx.lineTo(-s * 0.45, -s * 0.95);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffe9a8';
        ctx.fillRect(-s * 0.3, -s * 0.4, s * 0.6, s * 0.16);
        break;
      }
      case 'stand': {
        ctx.fillStyle = variant ? '#3a5a7a' : '#7a5a3a';
        ctx.fillRect(-s * 1.1, -s * 1.0, s * 2.2, s * 1.0);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        for (let r = 0; r < 3; r++) {
          ctx.fillRect(-s * 1.0, -s * (0.85 - r * 0.28), s * 2.0, s * 0.06);
        }
        break;
      }
      case 'gantry': {
        ctx.strokeStyle = '#d8d8d8';
        ctx.lineWidth = Math.max(3, s * 0.06);
        ctx.beginPath();
        ctx.moveTo(-s * 1.5, 0);
        ctx.lineTo(-s * 1.5, -s * 1.6);
        ctx.lineTo(s * 1.5, -s * 1.6);
        ctx.lineTo(s * 1.5, 0);
        ctx.stroke();
        ctx.fillStyle = '#e8491d';
        ctx.fillRect(-s * 1.1, -s * 1.6, s * 2.2, s * 0.4);
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(8, s * 0.26)}px ${'system-ui, sans-serif'}`;
        ctx.textAlign = 'center';
        ctx.fillText('PULAU BERAPI', 0, -s * 1.3);
        break;
      }
      case 'lavapool': {
        const pulse = 0.8 + 0.2 * Math.sin(time * 2.4 + variant);
        ctx.fillStyle = `rgba(255,${Math.floor(110 * pulse)},20,0.9)`;
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.06, s * 0.9, s * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,210,90,0.85)';
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.08, s * 0.5, s * 0.08, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'smoke': {
        ctx.fillStyle = 'rgba(120,105,95,0.5)';
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.ellipse(Math.sin(time * 0.5 + i * 2) * s * 0.2, -s * (0.4 + i * 0.35), s * (0.35 + i * 0.12), s * 0.22, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'ashhill': {
        ctx.fillStyle = '#6a6058';
        ctx.beginPath();
        ctx.moveTo(-s * 0.7, 0);
        ctx.quadraticCurveTo(0, -s * 0.9, s * 0.7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#8a8078';
        ctx.beginPath();
        ctx.moveTo(-s * 0.3, -s * 0.4);
        ctx.quadraticCurveTo(0, -s * 0.75, s * 0.25, -s * 0.45);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'ventrock': {
        ctx.fillStyle = '#4a4038';
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.2, s * 0.55, s * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.55, s * 0.2, s * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'stalag': {
        ctx.fillStyle = '#3a2a20';
        ctx.beginPath();
        ctx.moveTo(-s * 0.25, 0);
        ctx.lineTo(0, -s * 1.2);
        ctx.lineTo(s * 0.25, 0);
        ctx.closePath();
        ctx.fill();
        break;
      }
      default:
        break;
    }
    ctx.restore();
  }

  /** A rear-view race car. scale 1 = the player's car on screen. */
  function drawCar(car, cx, groundY, scale, opts = {}) {
    const w = 190 * scale;
    const h = 118 * scale;
    const lift = opts.airLift || 0; // body rises off the ground on crests
    const shadowScale = clamp(1 - lift / 90, 0.55, 1);
    // Contact shadow: an ellipse on the asphalt, always under the car.
    ctx.save();
    ctx.translate(cx, groundY + 6 * scale);
    ctx.scale(1, 0.32);
    ctx.fillStyle = `rgba(0,0,0,${0.5 * shadowScale})`;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.52 * shadowScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, groundY - lift);
    if (opts.spin) ctx.rotate(opts.spin * 0.9);
    ctx.rotate(car.lean || 0);
    // Rear wheels (spin with speed) + front wheels peeking at the sides.
    drawWheel(-w * 0.47, -h * 0.14, w * 0.17, car.wheelSpin, car.color);
    drawWheel(w * 0.47, -h * 0.14, w * 0.17, car.wheelSpin, car.color);
    drawWheel(-w * 0.44, -h * 0.52, w * 0.12, car.wheelSpin * 1.1, car.color);
    drawWheel(w * 0.44, -h * 0.52, w * 0.12, car.wheelSpin * 1.1, car.color);
    // Body: gradient shell with highlight.
    const bg = ctx.createLinearGradient(0, -h, 0, 0);
    bg.addColorStop(0, car.color);
    bg.addColorStop(0.55, car.color);
    bg.addColorStop(1, car.dark);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-w * 0.42, -h * 0.08);
    ctx.lineTo(-w * 0.46, -h * 0.62);
    ctx.quadraticCurveTo(-w * 0.4, -h * 0.86, -w * 0.28, -h * 0.88);
    ctx.lineTo(w * 0.28, -h * 0.88);
    ctx.quadraticCurveTo(w * 0.4, -h * 0.86, w * 0.46, -h * 0.62);
    ctx.lineTo(w * 0.42, -h * 0.08);
    ctx.quadraticCurveTo(w * 0.3, 0, -w * 0.3, 0);
    ctx.closePath();
    ctx.fill();
    // Rear window + driver helmet.
    ctx.fillStyle = '#14181f';
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -h * 0.62);
    ctx.lineTo(-w * 0.24, -h * 0.84);
    ctx.lineTo(w * 0.24, -h * 0.84);
    ctx.lineTo(w * 0.3, -h * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2f2f2';
    ctx.beginPath();
    ctx.arc(0, -h * 0.78, w * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = car.color;
    ctx.fillRect(-w * 0.09, -h * 0.84, w * 0.18, h * 0.07);
    // Spoiler.
    ctx.fillStyle = car.dark;
    ctx.fillRect(-w * 0.5, -h * 1.02, w * 0.1, h * 0.2);
    ctx.fillRect(w * 0.4, -h * 1.02, w * 0.1, h * 0.2);
    const sg = ctx.createLinearGradient(0, -h * 1.08, 0, -h * 0.92);
    sg.addColorStop(0, car.color);
    sg.addColorStop(1, car.dark);
    ctx.fillStyle = sg;
    ctx.fillRect(-w * 0.56, -h * 1.08, w * 1.12, h * 0.09);
    // Tail lights (brighter + glow when braking).
    const brake = opts.braking ? 1 : 0.45;
    ctx.fillStyle = `rgba(255,40,30,${brake})`;
    ctx.fillRect(-w * 0.42, -h * 0.34, w * 0.2, h * 0.09);
    ctx.fillRect(w * 0.22, -h * 0.34, w * 0.2, h * 0.09);
    if (opts.braking) {
      const gg = ctx.createRadialGradient(-w * 0.32, -h * 0.3, 2, -w * 0.32, -h * 0.3, w * 0.3);
      gg.addColorStop(0, 'rgba(255,60,40,0.5)');
      gg.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = gg;
      ctx.fillRect(-w * 0.62, -h * 0.6, w * 0.6, h * 0.6);
      const gg2 = ctx.createRadialGradient(w * 0.32, -h * 0.3, 2, w * 0.32, -h * 0.3, w * 0.3);
      gg2.addColorStop(0, 'rgba(255,60,40,0.5)');
      gg2.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = gg2;
      ctx.fillRect(w * 0.02, -h * 0.6, w * 0.6, h * 0.6);
    }
    // Number + exhausts.
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(9, h * 0.24)}px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.fillText(opts.number || '1', 0, -h * 0.42);
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(-w * 0.14, -h * 0.04, w * 0.045, 0, Math.PI * 2);
    ctx.arc(w * 0.14, -h * 0.04, w * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // Boost flames from the exhausts.
    if (opts.boost) {
      const fl = 0.7 + 0.3 * Math.sin(Date.now() / 30);
      ctx.fillStyle = 'rgba(255,170,40,0.95)';
      ctx.beginPath();
      ctx.moveTo(-w * 0.2, -h * 0.02);
      ctx.lineTo(-w * 0.14, h * 0.34 * fl);
      ctx.lineTo(-w * 0.08, -h * 0.02);
      ctx.closePath();
      ctx.moveTo(w * 0.08, -h * 0.02);
      ctx.lineTo(w * 0.14, h * 0.34 * fl);
      ctx.lineTo(w * 0.2, -h * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,240,150,0.95)';
      ctx.beginPath();
      ctx.moveTo(-w * 0.17, -h * 0.02);
      ctx.lineTo(-w * 0.14, h * 0.2 * fl);
      ctx.lineTo(-w * 0.11, -h * 0.02);
      ctx.closePath();
      ctx.moveTo(w * 0.11, -h * 0.02);
      ctx.lineTo(w * 0.14, h * 0.2 * fl);
      ctx.lineTo(w * 0.17, -h * 0.02);
      ctx.closePath();
      ctx.fill();
    }
    // Shield bubble.
    if (opts.shield) {
      ctx.strokeStyle = 'rgba(180,220,255,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -h * 0.5, w * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWheel(x, y, r, spin, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#151515';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a3a3a';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d8d8d8';
    ctx.lineWidth = Math.max(1.5, r * 0.14);
    for (let i = 0; i < 3; i++) {
      const a = spin + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMinimap(state) {
    const track = state.track;
    const mx = W - 218;
    const my = 14;
    const mw = 204;
    const mh = 132;
    ctx.save();
    ctx.fillStyle = PALETTE.panel;
    roundRect(mx - 8, my - 8, mw + 16, mh + 16, 10);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1;
    roundRect(mx - 8, my - 8, mw + 16, mh + 16, 10);
    ctx.stroke();
    // Ribbon: white edge, asphalt, gold centre.
    const pts = track.plan;
    const cx = mx + mw / 2;
    const cy = my + mh / 2;
    const sc = Math.min(mw / 2.5, mh / 2.2);
    const toXY = (p) => [cx + p.x * sc, cy + p.y * sc];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 11;
    strokePlan(toXY);
    ctx.strokeStyle = '#33333c';
    ctx.lineWidth = 9;
    strokePlan(toXY);
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    strokePlan(toXY);
    ctx.setLineDash([]);
    // Start tick.
    const s0 = toXY(pts[0]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s0[0] - 7, s0[1]);
    ctx.lineTo(s0[0] + 7, s0[1]);
    ctx.stroke();
    // Racer dots.
    const all = [state.player, ...state.rivals];
    for (const r of all) {
      const idx = Math.floor(r.z / VSEG) % track.N;
      const p = toXY(pts[idx]);
      ctx.fillStyle = r.isPlayer ? '#fff' : r.color;
      ctx.beginPath();
      ctx.arc(p[0], p[1], r.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (r.isPlayer) {
        ctx.strokeStyle = '#e8491d';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.restore();

    function strokePlan(toXY) {
      ctx.beginPath();
      const pts = track.plan;
      for (let i = 0; i <= pts.length; i++) {
        const p = toXY(pts[i % pts.length]);
        if (i === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawHUD(state) {
    const p = state.player;
    const theme = LAP_THEMES[p.lap - 1];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // Top-left: position + lap + sector.
    ctx.fillStyle = PALETTE.panel;
    roundRect(12, 12, 280, 92, 10);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `900 44px ${'system-ui, sans-serif'}`;
    ctx.fillText(`${p.place}/8`, 26, 58);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `800 22px ${'system-ui, sans-serif'}`;
    ctx.fillText(`LAP ${p.lap}/${3}`, 128, 48);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 15px ${'system-ui, sans-serif'}`;
    ctx.fillText(SECTORS[state.sector].name, 26, 88);
    ctx.fillStyle = '#ff8a3a';
    ctx.font = `700 13px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'right';
    ctx.fillText(theme.name, 278, 88);
    ctx.textAlign = 'left';

    // Top-centre: race timer + last lap.
    ctx.fillStyle = PALETTE.panel;
    roundRect(W / 2 - 130, 12, 260, 56, 10);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `800 26px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.fillText(formatTime(state.raceT), W / 2, 40);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 13px ${'system-ui, sans-serif'}`;
    const last = p.lapTimes.length ? formatTime(p.lapTimes[p.lapTimes.length - 1]) : '--:--.--';
    ctx.fillText(`LAP TERAKHIR ${last}`, W / 2, 60);
    ctx.textAlign = 'left';

    // Minimap (top-right).
    drawMinimap(state);

    // Bottom-right: speed + crystals.
    ctx.fillStyle = PALETTE.panel;
    roundRect(W - 232, H - 96, 220, 84, 10);
    ctx.fill();
    const kmh = Math.round((p.speed / PLAYER_MAX) * 320);
    ctx.fillStyle = '#fff';
    ctx.font = `900 40px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${kmh}`, W - 92, H - 40);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `700 16px ${'system-ui, sans-serif'}`;
    ctx.fillText('km/j', W - 26, H - 40);
    ctx.fillStyle = '#ff5a1a';
    ctx.font = `800 17px ${'system-ui, sans-serif'}`;
    ctx.fillText(`◆ ${p.crystals}`, W - 26, H - 66);
    ctx.textAlign = 'left';

    // Bottom-left: gadget slot + drift bar + slipstream.
    ctx.fillStyle = PALETTE.panel;
    roundRect(12, H - 96, 250, 84, 10);
    ctx.fill();
    if (p.gadget) {
      const g = GADGETS[p.gadget];
      ctx.fillStyle = g.color;
      roundRect(24, H - 84, 60, 60, 8);
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.font = `900 22px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.fillText('?', 54, H - 44);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = `800 15px ${'system-ui, sans-serif'}`;
      ctx.fillText(g.name, 96, H - 62);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `600 12px ${'system-ui, sans-serif'}`;
      ctx.fillText('[SPASI]', 96, H - 42);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      roundRect(24, H - 84, 60, 60, 8);
      ctx.fill();
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `800 14px ${'system-ui, sans-serif'}`;
      ctx.fillText('GADGET: —', 96, H - 52);
      ctx.font = `600 12px ${'system-ui, sans-serif'}`;
      ctx.fillText('lewati kotak "?"', 96, H - 34);
    }
    // Drift bar.
    const barW = 226;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(24, H - 20, barW, 9, 4);
    ctx.fill();
    if (p.driftT > 0 || p.boostT > 0) {
      const frac = p.boostT > 0 ? 1 : clamp(p.driftT / 3.1, 0, 1);
      const col = p.driftLevel >= 3 ? '#9b59d0' : p.driftLevel === 2 ? '#ff8a1a' : '#4fc3f7';
      ctx.fillStyle = col;
      roundRect(24, H - 20, barW * frac, 9, 4);
      ctx.fill();
    }
    if (p.slipstream) {
      ctx.fillStyle = '#4fc3f7';
      ctx.font = `900 16px ${'system-ui, sans-serif'}`;
      ctx.fillText('≫ SLIPSTREAM! +9%', 96, H - 24);
    }

    // Centre announcer.
    if (state.announcer && state.announcer.t > 0) {
      const a = state.announcer;
      const frac = clamp(a.t / 0.25, 0, 1);
      const alpha = clamp(a.t / 0.6, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(W / 2, H * 0.3);
      ctx.scale(1 + (1 - frac) * 0.25, 1 + (1 - frac) * 0.25);
      ctx.font = `900 44px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(a.text, 0, 0);
      ctx.fillStyle = a.color || '#fff';
      ctx.fillText(a.text, 0, 0);
      ctx.restore();
      ctx.textAlign = 'left';
    }
    // Fork hint.
    if (p.forkHint && p.forkHintT > 0) {
      const f = p.forkHint;
      ctx.fillStyle = PALETTE.panel;
      const msg = `→ ${f.right.name}: geser ke KANAN (lebih cepat!)  •  ${f.left.name}: geser ke KIRI (aman)`;
      ctx.font = `800 16px ${'system-ui, sans-serif'}`;
      const tw = ctx.measureText(msg).width + 28;
      roundRect(W / 2 - tw / 2, H - 150, tw, 36, 8);
      ctx.fill();
      ctx.fillStyle = '#ffd76a';
      ctx.textAlign = 'center';
      ctx.fillText(msg, W / 2, H - 126);
      ctx.textAlign = 'left';
    }
    // Touch controls.
    if (state.touchMode) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(96, H - 170, 52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(96 + state.input.touch.mx * 26, H - 170 + state.input.touch.my * 26, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242,201,76,0.85)';
      roundRect(W - 210, H - 220, 84, 54, 10);
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.font = `900 15px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.fillText('GADGET', W - 168, H - 188);
      ctx.fillStyle = 'rgba(79,195,247,0.85)';
      roundRect(W - 116, H - 220, 84, 54, 10);
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.fillText('DRIFT', W - 74, H - 188);
      ctx.textAlign = 'left';
    }
    // Countdown.
    if (state.mode === 'countdown' && state.countdownText) {
      ctx.save();
      ctx.font = `900 120px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 12;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(state.countdownText, W / 2, H / 2 - 40);
      ctx.fillStyle = state.countdownText === 'GO!' ? '#2ecc71' : '#fff';
      ctx.fillText(state.countdownText, W / 2, H / 2 - 40);
      ctx.restore();
      ctx.textAlign = 'left';
    }
  }

  function drawTitle(state) {
    ctx.fillStyle = 'rgba(10,6,8,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = `900 84px ${'system-ui, sans-serif'}`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText('PULAU BERAPI', W / 2, 190);
    ctx.fillText('PULAU BERAPI', W / 2, 190);
    ctx.fillStyle = '#ffb347';
    ctx.font = `800 26px ${'system-ui, sans-serif'}`;
    ctx.fillText('Dara balapan 3 lap mengelilingi gunung berapi yang aktif', W / 2, 238);
    ctx.fillStyle = '#fff';
    ctx.font = `700 20px ${'system-ui, sans-serif'}`;
    ctx.fillText('8 sektor  •  7 rival  •  drift + boost  •  5 gadget  •  slipstream  •  lava', W / 2, 276);
    const blink = 0.6 + 0.4 * Math.sin(state.time * 4);
    ctx.globalAlpha = blink;
    ctx.fillStyle = '#f2c94c';
    ctx.font = `900 30px ${'system-ui, sans-serif'}`;
    ctx.fillText('TEKAN ENTER / KETUK UNTUK MULAI', W / 2, 470);
    ctx.globalAlpha = 1;
    ctx.fillStyle = state.audioStarted ? '#2ecc71' : '#ffd76a';
    ctx.font = `700 17px ${'system-ui, sans-serif'}`;
    ctx.fillText(state.audioStarted ? '♪ MUSIK BERBUNYI' : '♪ KETUK LAYAR / KLIK SEKALI — MUSIK LANGSUNG BERBUNYI', W / 2, 512);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 15px ${'system-ui, sans-serif'}`;
    ctx.fillText('W/↑ gas   •   S/↓ rem   •   A D setir   •   SHIFT drift   •   SPASI gadget   •   P jeda   •   M musik   •   R ulang', W / 2, 556);
    if (state.best) {
      ctx.fillStyle = '#f2c94c';
      ctx.font = `800 17px ${'system-ui, sans-serif'}`;
      ctx.fillText(`WAKTU TERBAIK: ${formatTime(state.best.time)}  •  POSISI TERBAIK: ${ordinal(state.best.place)}`, W / 2, 592);
    }
    ctx.textAlign = 'left';
  }

  function drawPaused(state) {
    ctx.fillStyle = 'rgba(8,6,10,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = `900 56px ${'system-ui, sans-serif'}`;
    ctx.fillText('JEDA', W / 2, H / 2 - 20);
    ctx.font = `700 20px ${'system-ui, sans-serif'}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('P / ESC lanjut  •  R ulang dari awal', W / 2, H / 2 + 24);
    ctx.textAlign = 'left';
  }

  function drawResults(state) {
    const p = state.player;
    ctx.fillStyle = 'rgba(8,6,10,0.86)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    const win = p.place === 1;
    ctx.fillStyle = win ? '#f2c94c' : '#fff';
    ctx.font = `900 58px ${'system-ui, sans-serif'}`;
    ctx.fillText(win ? 'JUARA 1!' : `FINISH — POSISI ${p.place}`, W / 2, 130);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `700 20px ${'system-ui, sans-serif'}`;
    ctx.fillText(`Total ${formatTime(state.raceT)}   •   Lap tercepat ${formatTime(Math.min(...p.lapTimes))}   •   Kristal ${p.crystals}   •   Skor ${p.score}`, W / 2, 172);
    // Standings.
    ctx.font = `800 22px ${'system-ui, sans-serif'}`;
    const order = [...state.results].sort((a, b) => a.place - b.place);
    order.forEach((r, i) => {
      const y = 224 + i * 38;
      ctx.fillStyle = r.isPlayer ? '#f2c94c' : '#fff';
      const line = `${r.place}. ${r.name}   ${r.finished ? formatTime(r.finishT) : 'DNF'}`;
      ctx.fillText(line, W / 2, y);
      if (i === 0 && r.isPlayer) {
        ctx.fillStyle = '#f2c94c';
        ctx.font = `900 22px ${'system-ui, sans-serif'}`;
        ctx.fillText('★', W / 2 - 190, y);
      }
    });
    ctx.fillStyle = '#ffd76a';
    ctx.font = `900 24px ${'system-ui, sans-serif'}`;
    const blink = 0.6 + 0.4 * Math.sin(state.time * 4);
    ctx.globalAlpha = blink;
    ctx.fillText('TEKAN R UNTUK BALAPAN LAGI', W / 2, 580);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  function drawParticles(state) {
    for (const pt of state.particles) {
      const a = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.globalAlpha = a * (pt.alpha || 0.8);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (1 + (1 - a) * 1.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Ash falling over the whole screen (screen space, denser per lap). */
  function drawAsh(state) {
    const theme = LAP_THEMES[state.player.lap - 1];
    const n = Math.floor(26 * theme.ash);
    ctx.fillStyle = 'rgba(60,50,45,0.55)';
    for (let i = 0; i < n; i++) {
      const x = ((i * 173 + state.time * (18 + i * 3)) % (W + 40)) - 20;
      const y = ((i * 97 + state.time * (46 + (i % 5) * 9)) % (H + 20)) - 10;
      ctx.fillRect(x, y, 3, 3);
    }
  }

  // The player's car sits at a fixed screen spot: centre-bottom.
  const PLAYER_MAX = 5400;

  function draw(state) {
    const track = state.track;
    const p = state.player;
    const lap = p.lap;
    const theme = LAP_THEMES[lap - 1];
    ctx.clearRect(0, 0, W, H);

    // Camera follows the player.
    const pos = p.z;
    const baseIndex = Math.floor(pos / VSEG) % track.N;
    const baseSeg = track.segments[baseIndex];
    const basePct = (pos % VSEG) / VSEG;
    const playerY = lerp(baseSeg.p1.y, baseSeg.p2.y, basePct);
    const camX = p.x * ROAD.roadWidth;
    const camY = playerY + ROAD.cameraHeight;
    const camZ = pos;
    const inTunnel = state.sector === 4;

    drawSky(theme, state.time, state.curveTotal || 0, inTunnel && state.mode === 'play');

    // Forward pass: project segments far to near, draw road, remember clip.
    let maxY = H;
    let x = 0;
    let dx = -(baseSeg.curve * basePct);
    let curveTotal = 0;
    const N = track.N;
    const rendered = [];
    for (let n = 0; n < ROAD.drawDistance; n++) {
      const seg = track.segments[(baseIndex + n) % N];
      const looped = (baseIndex + n) >= N;
      const zOff = looped ? track.length : 0;
      seg.clip = maxY;
      seg.fog = 1 - Math.exp(-((n / ROAD.drawDistance) ** 2) * ROAD.fogDensity * 1.4);
      const p1 = projectEnd(x, seg.p1.y, seg.p1.z - zOff, camX, camY, camZ);
      const p2 = projectEnd(x + dx, seg.p2.y, seg.p2.z - zOff, camX, camY, camZ);
      x += dx;
      dx += seg.curve;
      curveTotal += seg.curve;
      if (!p1 || !p2) continue;
      // Skip a segment whose far end sits below its near end (hidden behind
      // a crest) or below the clip set by nearer segments.
      if (p2.y >= p1.y || p2.y >= maxY) continue;
      const drawn = renderSegment(seg, p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, seg.sector, seg.fog, lap, baseIndex);
      seg.render = { ...drawn, scale: p1.scale, y1: p1.y, y2: p2.y, x1: p1.x, w1: p1.w };
      rendered.push(seg);
      maxY = p1.y;
    }
    state.curveTotal = curveTotal * 0.001;

    // Sprites + road items, far to near (reverse of the forward pass).
    for (let i = rendered.length - 1; i >= 0; i--) {
      const seg = rendered[i];
      const r = seg.render;
      if (!r) continue;
      const clipY = seg.clip;
      // Item box.
      if (seg.itemBox && !seg.itemBox.taken) {
        const bx = r.x1 + r.w1 * seg.itemBox.x;
        const by = r.y1;
        if (by < clipY && r.scale > 0.0004) {
          const s = r.scale * 700;
          ctx.save();
          ctx.translate(bx, by - s * 0.5);
          ctx.fillStyle = '#f2c94c';
          ctx.strokeStyle = '#b8932a';
          ctx.lineWidth = 2;
          ctx.fillRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8);
          ctx.strokeRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8);
          ctx.fillStyle = '#111';
          ctx.font = `900 ${Math.max(8, s * 0.55)}px ${'system-ui, sans-serif'}`;
          ctx.textAlign = 'center';
          ctx.fillText('?', 0, s * 0.2);
          ctx.textAlign = 'left';
          ctx.restore();
        }
      }
      // Crystals on the road.
      for (const c of seg.crystals) {
        if (c.taken) continue;
        const cxp = r.x1 + r.w1 * c.x;
        if (r.y1 < clipY && r.scale > 0.0004) {
          const s = r.scale * 520;
          const bob = Math.sin(state.time * 4 + seg.index) * s * 0.12;
          ctx.save();
          ctx.translate(cxp, r.y1 - s * 0.5 + bob);
          ctx.fillStyle = '#ff7a1a';
          ctx.beginPath();
          ctx.moveTo(0, -s * 0.5);
          ctx.lineTo(s * 0.28, 0);
          ctx.lineTo(0, s * 0.5);
          ctx.lineTo(-s * 0.28, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#ffd76a';
          ctx.beginPath();
          ctx.moveTo(0, -s * 0.5);
          ctx.lineTo(s * 0.12, 0);
          ctx.lineTo(-s * 0.12, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
      // Fallen rocks (lap 2+).
      if (seg.rock !== null && seg.rock !== undefined && lap >= 2) {
        const rx = r.x1 + r.w1 * seg.rock;
        if (r.y1 < clipY) drawSprite('rock', rx, r.y1, r.scale * 1.1, 0, state.time, 1);
      }
      // Steam vent jet (lap 2+).
      if (seg.vent && lap >= 2) {
        const vent = seg.vent;
        const phase = (state.time + vent.phase) % vent.period;
        if (phase < 0.9) {
          const vx = r.x1 + r.w1 * (vent.seg % 2 === 0 ? 0.5 : -0.5);
          const jetH = r.scale * 9000 * (0.5 + phase);
          const jg = ctx.createLinearGradient(0, r.y1, 0, r.y1 - jetH);
          jg.addColorStop(0, 'rgba(255,255,255,0.85)');
          jg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = jg;
          ctx.fillRect(vx - r.w1 * 0.12, r.y1 - jetH, r.w1 * 0.24, jetH);
        }
      }
      // Lava crossing glow on the ground beside the road is drawn in renderSegment.
      // Roadside sprites.
      for (const sp of seg.sprites) {
        const sx = r.x1 + r.w1 * sp.offset;
        if (r.y1 < clipY) drawSprite(sp.kind, sx, r.y1, r.scale * sp.scale, sp.variant, state.time, theme.glow);
      }
    }

    // Missiles + traps (world-anchored, drawn at their segment).
    for (const m of state.missiles) {
      const seg = track.segmentAt(m.z);
      const r = seg.render;
      if (!r || r.y1 >= seg.clip) continue;
      const mx = r.x1 + r.w1 * m.x;
      const s = r.scale * 800;
      ctx.save();
      ctx.translate(mx, r.y1 - s * 0.5);
      ctx.fillStyle = '#ff5a1a';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(3, s * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, s * 0.2), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    for (const t of state.traps) {
      const seg = track.segmentAt(t.z);
      const r = seg.render;
      if (!r || r.y1 >= seg.clip) continue;
      const tx = r.x1 + r.w1 * t.x;
      const s = r.scale * 700;
      ctx.save();
      ctx.translate(tx, r.y1 - s * 0.2);
      ctx.fillStyle = '#7a6a8a';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(3, s * 0.35), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d8c8f0';
      ctx.font = `900 ${Math.max(7, s * 0.4)}px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.fillText('!', 0, s * 0.14);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    // Rivals, far to near (finished rivals keep cruising past the line).
    const racers = [...state.rivals];
    racers.sort((a, b) => b.z - a.z);
    for (const r of racers) {
      const dz = r.z - pos;
      if (dz < -VSEG * 2 || dz > ROAD.drawDistance * VSEG) continue;
      const seg = track.segmentAt(r.z);
      const rr = seg.render;
      if (!rr || rr.y1 >= seg.clip) continue;
      const rx = rr.x1 + rr.w1 * r.x;
      const scale = clamp(rr.scale * 1.15, 0.02, 1.4);
      // Rival cars sit ON the road: ground y is the segment's screen y.
      drawCar(r, rx, rr.y1, scale, {
        braking: false,
        boost: r.boostT > 0,
        shield: r.shieldT > 0,
        spin: r.spinT > 0 ? Math.sin(state.time * 14) * r.spinT : 0,
        number: String(state.rivals.indexOf(r) + 2),
        airLift: r.airT > 0 ? 14 * scale : 0,
      });
      // Name tag when close.
      if (scale > 0.25) {
        ctx.font = `800 ${Math.max(10, 15 * scale)}px ${'system-ui, sans-serif'}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillText(r.name, rx + 1, rr.y1 - 128 * scale + 1);
        ctx.fillStyle = '#fff';
        ctx.fillText(r.name, rx, rr.y1 - 128 * scale);
        ctx.textAlign = 'left';
      }
    }

    // Player car (fixed screen spot, grounded on the road).
    // Hidden on the results screen so it never sits under the standings.
    if (state.mode !== 'results') {
      const playerGroundY = H - 46;
      const airLift = p.airT > 0 ? Math.sin((0.4 - p.airT) / 0.4 * Math.PI) * 26 : 0;
      drawCar(p, W / 2, playerGroundY, 1, {
        braking: state.input.brake(),
        boost: p.boostT > 0,
        shield: p.shieldT > 0,
        spin: p.spinT > 0 ? Math.sin(state.time * 14) * p.spinT : 0,
        number: '1',
        airLift,
      });
    }

    drawParticles(state);
    // Ash falls in every mode; denser each lap.
    if (state.mode === 'play' || state.mode === 'countdown') drawAsh(state);
    // Tunnel darkness: a ceiling band + vignette when inside the cave.
    if (inTunnel && state.mode === 'play') {
      const tg = ctx.createLinearGradient(0, 0, 0, H * 0.3);
      tg.addColorStop(0, 'rgba(10,6,4,0.85)');
      tg.addColorStop(1, 'rgba(10,6,4,0)');
      ctx.fillStyle = tg;
      ctx.fillRect(0, 0, W, H * 0.3);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 26;
      ctx.strokeRect(-13, -13, W + 26, H + 26);
    }
    // Red vignette on damage.
    if (state.hurtT > 0) {
      const a = clamp(state.hurtT, 0, 0.5);
      const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
      vg.addColorStop(0, 'rgba(229,72,77,0)');
      vg.addColorStop(1, `rgba(229,72,77,${a})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }

    // No HUD under the title screen — the title carries its own text.
    if (state.mode !== 'title') drawHUD(state);
    if (state.mode === 'title') drawTitle(state);
    if (state.mode === 'paused') drawPaused(state);
    if (state.mode === 'results') drawResults(state);
  }

  return { draw, drawCar };
}
