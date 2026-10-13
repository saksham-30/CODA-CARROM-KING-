import type { Coin, Striker, AimInfo, PhysicsDebugInfo } from '../types';
import type { Piece as SharedPiece, PieceColor, StrikerState } from 'codacarrom-shared';
import {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP,
  BOARD_SIZE,
  COIN_RADIUS,
  CUSHION_THICKNESS,
  FRAME_THICKNESS,
  POCKETS,
  POCKET_RADIUS,
  STRIKER_RADIUS,
} from '../config';

/**
 * Draws the carrom board and pieces onto a canvas.
 * Handles device-pixel-ratio scaling and responsive sizing so the
 * board never distorts. All drawing is in logical board units.
 */
export class BoardRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private cssSize = 0;
  private scale = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.resize();
  }

  /** Recompute backing store size and scale from the canvas CSS size. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    this.cssSize = size;
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(size * this.dpr);
    this.canvas.height = Math.round(size * this.dpr);
    this.scale = size / BOARD_SIZE;
  }

  /** Convert a canvas pointer event position to logical board coordinates. */
  toBoardCoords(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    // Board is centred inside the (possibly non-square) canvas element.
    const offsetX = (rect.width - this.cssSize) / 2;
    const offsetY = (rect.height - this.cssSize) / 2;
    const x = (clientX - rect.left - offsetX) / this.scale;
    const y = (clientY - rect.top - offsetY) / this.scale;
    return { x, y };
  }

  /** Render the full board state. */
  render(
    coins: Coin[],
    striker: Striker,
    aim: AimInfo | null,
    debug: PhysicsDebugInfo | null = null,
  ): void {
    const { ctx, scale, cssSize } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);

    ctx.save();
    ctx.scale(scale, scale);

    this.drawFrame();
    this.drawCushions();
    this.drawPlayingSurface();
    this.drawCenterMarkings();
    this.drawBaselines();
    this.drawCornerDecorations();
    this.drawPockets();
    this.drawCoins(coins);
    this.drawStriker(striker);
    if (aim) this.drawAimGuide(aim);
    if (debug) this.drawDebug(coins, striker, debug);

    ctx.restore();
  }

  /** Render from plain position data (multiplayer / server-authoritative state). */
  renderPieces(pieces: SharedPiece[], striker: StrikerState, aim: AimInfo | null): void {
    const { ctx, scale, cssSize } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);

    ctx.save();
    ctx.scale(scale, scale);

    this.drawFrame();
    this.drawCushions();
    this.drawPlayingSurface();
    this.drawCenterMarkings();
    this.drawBaselines();
    this.drawCornerDecorations();
    this.drawPockets();

    for (const piece of pieces) {
      if (piece.pocketed) continue;
      this.drawDisc(piece.position.x, piece.position.y, COIN_RADIUS, piece.color as PieceColor);
    }

    if (striker.active) {
      this.drawDisc(striker.position.x, striker.position.y, STRIKER_RADIUS, 'striker');
    }

    if (aim) this.drawAimGuide(aim);

    ctx.restore();
  }

  /**
   * Outer wooden frame. Built in layers: a dark wood base, a lighter
   * highlight bevel, and a fine inner hairline to give the frame depth.
   */
  private drawFrame(): void {
    const { ctx } = this;
    const f = FRAME_THICKNESS;
    const outer = -f;
    const inner = BOARD_SIZE + f;
    const size = BOARD_SIZE + f * 2;

    // Soft drop shadow under the whole board to lift it off the page.
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#3a2612';
    ctx.fillRect(outer, outer, size, size);
    ctx.restore();

    // Base frame wood — vertical gradient for a natural top-lit look.
    const base = ctx.createLinearGradient(0, outer, 0, inner);
    base.addColorStop(0, '#7a4f28');
    base.addColorStop(0.5, '#5c3a1e');
    base.addColorStop(1, '#4a2e16');
    ctx.fillStyle = base;
    ctx.fillRect(outer, outer, size, size);

    // Wood grain streaks on the frame.
    ctx.save();
    ctx.beginPath();
    ctx.rect(outer, outer, size, size);
    ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1;
    for (let y = outer; y < inner; y += 5) {
      ctx.beginPath();
      ctx.moveTo(outer, y);
      ctx.bezierCurveTo(
        outer + size * 0.3, y + 1.5,
        outer + size * 0.7, y - 1.5,
        inner, y,
      );
      ctx.stroke();
    }
    ctx.restore();

    // Outer dark edge to ground the board.
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 3;
    ctx.strokeRect(outer + 1.5, outer + 1.5, size - 3, size - 3);

    // Inner bevel highlight (top-left light).
    ctx.strokeStyle = 'rgba(255,210,160,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(outer + 4, outer + 4, size - 8, size - 8);

    // Fine inner hairline separating frame from cushions.
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-0.5, -0.5, BOARD_SIZE + 1, BOARD_SIZE + 1);
  }

  /**
   * Cushion strips — the raised cream-coloured bumpers that run along
   * each side just inside the wooden frame. Drawn as strips with a
   * subtle gradient so they look slightly raised.
   */
  private drawCushions(): void {
    const { ctx } = this;
    const c = CUSHION_THICKNESS;

    // Each cushion strip stops short of the corners to leave room for
    // the pocket openings (mirrors the physics wall gaps).
    const inset = POCKET_RADIUS + 6;
    const stripColor = ctx.createLinearGradient(0, 0, 0, c);
    stripColor.addColorStop(0, '#f3ead4');
    stripColor.addColorStop(1, '#d9c9a3');

    const drawStrip = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = stripColor;
      ctx.fillRect(x, y, w, h);
      // Top highlight.
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x, y, w, 1.5);
      // Bottom shadow.
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, y + h - 1.5, w, 1.5);
    };

    // Top cushion.
    drawStrip(inset, 0, BOARD_SIZE - inset * 2, c);
    // Bottom cushion.
    drawStrip(inset, BOARD_SIZE - c, BOARD_SIZE - inset * 2, c);

    // Left and right cushions use a vertical gradient.
    const vStrip = ctx.createLinearGradient(0, 0, c, 0);
    vStrip.addColorStop(0, '#f3ead4');
    vStrip.addColorStop(1, '#d9c9a3');
    const drawVStrip = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = vStrip;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x, y, 1.5, h);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x + w - 1.5, y, 1.5, h);
    };
    drawVStrip(0, inset, c, BOARD_SIZE - inset * 2);
    drawVStrip(BOARD_SIZE - c, inset, c, BOARD_SIZE - inset * 2);
  }

  private drawPlayingSurface(): void {
    const { ctx } = this;
    const c = CUSHION_THICKNESS;
    // Playing area sits inside the cushion strips.
    const x0 = c;
    const y0 = c;
    const w = BOARD_SIZE - c * 2;
    const h = BOARD_SIZE - c * 2;

    // Warm walnut radial gradient, brighter at centre for a polished sheen.
    const grad = ctx.createRadialGradient(
      BOARD_SIZE / 2, BOARD_SIZE / 2, 40,
      BOARD_SIZE / 2, BOARD_SIZE / 2, BOARD_SIZE * 0.75,
    );
    grad.addColorStop(0, '#e8bc7e');
    grad.addColorStop(0.55, '#cf9a58');
    grad.addColorStop(1, '#a67234');
    ctx.fillStyle = grad;
    ctx.fillRect(x0, y0, w, h);

    // Subtle wood grain lines.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, w, h);
    ctx.clip();
    ctx.strokeStyle = 'rgba(90, 55, 20, 0.05)';
    ctx.lineWidth = 1;
    for (let y = y0; y < y0 + h; y += 7) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.bezierCurveTo(
        x0 + w * 0.3, y + 1.2,
        x0 + w * 0.7, y - 1.2,
        x0 + w, y,
      );
      ctx.stroke();
    }
    // Faint diagonal grain to break up the horizontals.
    ctx.strokeStyle = 'rgba(90, 55, 20, 0.025)';
    for (let i = -h; i < w; i += 14) {
      ctx.beginPath();
      ctx.moveTo(x0 + i, y0);
      ctx.lineTo(x0 + i + h, y0 + h);
      ctx.stroke();
    }
    ctx.restore();

    // Vignette to darken the edges near the cushions.
    const vig = ctx.createRadialGradient(
      BOARD_SIZE / 2, BOARD_SIZE / 2, BOARD_SIZE * 0.35,
      BOARD_SIZE / 2, BOARD_SIZE / 2, BOARD_SIZE * 0.72,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(60, 30, 5, 0.22)');
    ctx.fillStyle = vig;
    ctx.fillRect(x0, y0, w, h);
  }

  /**
   * Pockets are rendered as recessed holes: an outer wooden rim, a
   * dark radial-gradient cavity, and an inner shadow to sell depth.
   * The visible pocket radius matches POCKET_RADIUS so detection and
   * visuals stay aligned.
   */
  private drawPockets(): void {
    const { ctx } = this;
    for (const p of POCKETS) {
      // Soft cast shadow around the pocket.
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.arc(p.x + 1.5, p.y + 2.5, POCKET_RADIUS + 6, 0, Math.PI * 2);
      ctx.fill();

      // Outer wooden rim (slightly larger than the hole).
      const rim = ctx.createRadialGradient(p.x, p.y, POCKET_RADIUS, p.x, p.y, POCKET_RADIUS + 9);
      rim.addColorStop(0, '#3a2612');
      rim.addColorStop(0.6, '#5c3a1e');
      rim.addColorStop(1, 'rgba(92,58,30,0)');
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(p.x, p.y, POCKET_RADIUS + 9, 0, Math.PI * 2);
      ctx.fill();

      // Rim highlight ring.
      ctx.strokeStyle = 'rgba(255,210,160,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, POCKET_RADIUS + 2, 0, Math.PI * 2);
      ctx.stroke();

      // The cavity — dark centre fading to a slightly lighter edge to
      // imply depth and a catch at the rim.
      const cavity = ctx.createRadialGradient(
        p.x, p.y, 1,
        p.x, p.y, POCKET_RADIUS,
      );
      cavity.addColorStop(0, '#000000');
      cavity.addColorStop(0.7, '#0a0603');
      cavity.addColorStop(1, '#1a1008');
      ctx.fillStyle = cavity;
      ctx.beginPath();
      ctx.arc(p.x, p.y, POCKET_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      // Inner shadow ring to make the rim feel recessed.
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, POCKET_RADIUS - 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /**
   * Baselines drawn as two parallel lines with circular end caps,
   * matching a real carrom board's striker lines.
   */
  private drawBaselines(): void {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(50, 28, 8, 0.6)';
    ctx.lineWidth = 1.6;

    const gap = 7; // gap between the two parallel lines
    const endR = 10;

    for (const y of [BASELINE_TOP, BASELINE_BOTTOM]) {
      // Two parallel lines.
      for (const off of [-gap / 2, gap / 2]) {
        ctx.beginPath();
        ctx.moveTo(BASELINE_MIN_X, y + off);
        ctx.lineTo(BASELINE_MAX_X, y + off);
        ctx.stroke();
      }
      // End circles.
      for (const x of [BASELINE_MIN_X, BASELINE_MAX_X]) {
        ctx.beginPath();
        ctx.arc(x, y, endR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  /**
   * Centre markings: a small solid red dot for the queen's spot, an
   * inner ring, and an outer ring. Plus four diagonal arrow lines
   * pointing from near each corner toward the centre.
   */
  private drawCenterMarkings(): void {
    const { ctx } = this;
    const cx = BOARD_SIZE / 2;
    const cy = BOARD_SIZE / 2;
    const mark = 'rgba(50, 28, 8, 0.5)';

    // Outer circle.
    ctx.strokeStyle = mark;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, COIN_RADIUS * 4.2, 0, Math.PI * 2);
    ctx.stroke();

    // Inner circle.
    ctx.beginPath();
    ctx.arc(cx, cy, COIN_RADIUS * 2.1, 0, Math.PI * 2);
    ctx.stroke();

    // Red queen's spot (small filled circle at dead centre).
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.arc(cx, cy, COIN_RADIUS * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(127,16,16,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Four diagonal arrows from near the corners toward the centre.
    this.drawCornerArrows();
  }

  /** Draws the four decorative arrow lines pointing at the centre. */
  private drawCornerArrows(): void {
    const { ctx } = this;
    const c = CUSHION_THICKNESS;
    const cx = BOARD_SIZE / 2;
    const cy = BOARD_SIZE / 2;
    // Arrows start near the inner corner of the cushion area.
    const start = c + 30;
    const end = c + 110;

    ctx.strokeStyle = 'rgba(50, 28, 8, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';

    const corners = [
      { sx: start, sy: start, dir: 1 },     // top-left -> down-right
      { sx: BOARD_SIZE - start, sy: start, dir: -1 }, // top-right -> down-left
      { sx: start, sy: BOARD_SIZE - start, dir: -1 }, // bottom-left -> up-right
      { sx: BOARD_SIZE - start, sy: BOARD_SIZE - start, dir: 1 }, // bottom-right -> up-left
    ];

    for (const corner of corners) {
      const dx = (cx - corner.sx);
      const dy = (cy - corner.sy);
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const x1 = corner.sx;
      const y1 = corner.sy;
      const x2 = corner.sx + ux * (end - start);
      const y2 = corner.sy + uy * (end - start);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Arrowhead.
      const ah = 8;
      const ang = Math.atan2(uy, ux);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ah * Math.cos(ang - Math.PI / 6), y2 - ah * Math.sin(ang - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ah * Math.cos(ang + Math.PI / 6), y2 - ah * Math.sin(ang + Math.PI / 6));
      ctx.stroke();
    }
  }

  /** Concentric decorative rings around each pocket corner. */
  private drawCornerDecorations(): void {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(50, 28, 8, 0.4)';
    ctx.lineWidth = 1.2;
    for (const p of POCKETS) {
      for (const r of [POCKET_RADIUS + 16, POCKET_RADIUS + 24]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawCoins(coins: Coin[]): void {
    for (const coin of coins) {
      if (coin.pocketed) continue;
      this.drawDisc(coin.body.position.x, coin.body.position.y, COIN_RADIUS, coin.color);
    }
  }

  private drawStriker(striker: Striker): void {
    if (!striker.active) return;
    const { x, y } = striker.body.position;
    this.drawDisc(x, y, STRIKER_RADIUS, 'striker');
  }

  private drawDisc(x: number, y: number, r: number, kind: 'white' | 'black' | 'red' | 'striker'): void {
    const { ctx } = this;
    const colors: Record<typeof kind, { fill: string; edge: string }> = {
      white: { fill: '#f5efe0', edge: '#b8a878' },
      black: { fill: '#2a231c', edge: '#0c0a08' },
      red: { fill: '#b91c1c', edge: '#7f1010' },
      striker: { fill: '#e8e4dc', edge: '#8a8275' },
    };
    const c = colors[kind];

    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.arc(x + 1.5, y + 2.5, r, 0, Math.PI * 2);
    ctx.fill();

    // Body with a subtle radial highlight for a glossy look.
    const bodyGrad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    bodyGrad.addColorStop(0, this.lighten(c.fill, 0.18));
    bodyGrad.addColorStop(1, c.fill);
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Edge ring.
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner ring detail.
    ctx.strokeStyle = `${c.edge}88`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** Lighten a hex color by mixing with white (amount 0..1). */
  private lighten(hex: string, amount: number): string {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const num = parseInt(m[1], 16);
    let r = (num >> 16) & 0xff;
    let g = (num >> 8) & 0xff;
    let b = num & 0xff;
    r = Math.round(r + (255 - r) * amount);
    g = Math.round(g + (255 - g) * amount);
    b = Math.round(b + (255 - b) * amount);
    return `rgb(${r},${g},${b})`;
  }

  private drawAimGuide(aim: AimInfo): void {
    const { ctx } = this;
    const { strikerPos, direction, power } = aim;

    // Dashed aim line from the striker in the shot direction.
    const len = 80 + power * 160;
    const endX = strikerPos.x + direction.x * len;
    const endY = strikerPos.y + direction.y * len;

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(strikerPos.x, strikerPos.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.restore();

    // Power arc around the striker.
    const arcRadius = STRIKER_RADIUS + 8;
    ctx.strokeStyle = `rgba(245, 158, 11, ${0.4 + power * 0.6})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(strikerPos.x, strikerPos.y, arcRadius, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();
  }

  /**
   * Dev-only physics debug overlay: body centres and radii, velocity
   * vectors with speed labels, collision contacts with normals, and the
   * timestep/step-count readout. Never drawn during normal gameplay.
   */
  private drawDebug(coins: Coin[], striker: Striker, debug: PhysicsDebugInfo): void {
    const { ctx } = this;

    const drawBodyDebug = (
      x: number, y: number, r: number, vx: number, vy: number, tint: string,
    ) => {
      // Centre dot + radius circle.
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = tint;
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Velocity vector, scaled for visibility.
      const speed = Math.hypot(vx, vy);
      if (speed > 0.01) {
        const ex = x + vx * 12;
        const ey = y + vy * 12;
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        ctx.fillStyle = '#22d3ee';
        ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(speed.toFixed(1), x + 5, y - r - 5);
      }
    };

    for (const coin of coins) {
      if (coin.pocketed) continue;
      drawBodyDebug(
        coin.body.position.x, coin.body.position.y, COIN_RADIUS,
        coin.body.velocity.x, coin.body.velocity.y,
        'rgba(56, 189, 248, 0.9)',
      );
    }
    if (striker.active) {
      drawBodyDebug(
        striker.body.position.x, striker.body.position.y, STRIKER_RADIUS,
        striker.body.velocity.x, striker.body.velocity.y,
        'rgba(250, 204, 21, 0.95)',
      );
    }

    // Collision contacts + normals.
    for (const c of debug.contacts) {
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + c.nx * 26, c.y + c.ny * 26);
      ctx.stroke();
    }

    // Readout bar in the bottom frame: timestep, steps, contact count.
    const barY = BOARD_SIZE + FRAME_THICKNESS * 0.15;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(BOARD_SIZE / 2 - 150, barY, 300, FRAME_THICKNESS * 0.7);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 14px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `dt ${debug.fixedDt.toFixed(2)}ms | steps ${debug.steps} | contacts ${debug.contacts.length}`,
      BOARD_SIZE / 2,
      barY + FRAME_THICKNESS * 0.35,
    );
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
