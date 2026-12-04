import type { Coin, Striker, AimInfo, PhysicsDebugInfo } from '../types';
import type { ImpactEvent, Piece as SharedPiece, PieceColor, StrikerState } from 'codacarrom-shared';
import {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP,
  BOARD_SIZE,
  COIN_RADIUS,
  CUSHION_THICKNESS,
  FRAME_THICKNESS,
  getPocketJawSegments,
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
  private impactRings: Array<ImpactEvent & { startedAt: number }> = [];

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
    // Include the raised wooden rail in the canvas bounds. The previous
    // scale used BOARD_SIZE alone, which clipped the frame beyond the board.
    this.scale = size / (BOARD_SIZE + FRAME_THICKNESS * 2);
  }

  addImpacts(impacts: ImpactEvent[]): void {
    const startedAt = performance.now();
    for (const impact of impacts) this.impactRings.push({ ...impact, startedAt });
    if (this.impactRings.length > 24) this.impactRings.splice(0, this.impactRings.length - 24);
  }

  /** Convert a canvas pointer event position to logical board coordinates. */
  toBoardCoords(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    // Board is centred inside the (possibly non-square) canvas element.
    const offsetX = (rect.width - this.cssSize) / 2;
    const offsetY = (rect.height - this.cssSize) / 2;
    const x = (clientX - rect.left - offsetX) / this.scale - FRAME_THICKNESS;
    const y = (clientY - rect.top - offsetY) / this.scale - FRAME_THICKNESS;
    return { x, y };
  }

  /** Render the full board state. */
  render(
    coins: Coin[],
    striker: Striker,
    aim: AimInfo | null,
    debug: PhysicsDebugInfo | null = null,
    activeBaselineY = BASELINE_BOTTOM,
  ): void {
    const { ctx, scale, cssSize } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(FRAME_THICKNESS, FRAME_THICKNESS);

    this.drawFrame();
    this.drawPlayingSurface();
    this.drawCushions();
    this.drawCenterMarkings();
    this.drawBaselines(activeBaselineY);
    this.drawCornerDecorations();
    this.drawPockets();
    this.drawCoins(coins);
    this.drawStriker(striker);
    this.drawImpactRings();
    if (aim) {
      this.drawAimGuide(
        aim,
        coins.map((coin) => ({ position: coin.body.position, pocketed: coin.pocketed })),
      );
    }
    if (debug) this.drawDebug(coins, striker, debug);

    ctx.restore();
  }

  /** Render from plain position data (multiplayer / server-authoritative state). */
  renderPieces(
    pieces: SharedPiece[],
    striker: StrikerState,
    aim: AimInfo | null,
    activeBaselineY = BASELINE_BOTTOM,
  ): void {
    const { ctx, scale, cssSize } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(FRAME_THICKNESS, FRAME_THICKNESS);

    this.drawFrame();
    this.drawPlayingSurface();
    this.drawCushions();
    this.drawCenterMarkings();
    this.drawBaselines(activeBaselineY);
    this.drawCornerDecorations();
    this.drawPockets();

    for (const piece of pieces) {
      if (piece.pocketed) continue;
      this.drawDisc(piece.position.x, piece.position.y, COIN_RADIUS, piece.color as PieceColor, piece.angle);
    }

    if (striker.active) {
      this.drawDisc(striker.position.x, striker.position.y, STRIKER_RADIUS, 'striker', striker.angle);
    }

    this.drawImpactRings();
    if (aim) this.drawAimGuide(aim, pieces);

    ctx.restore();
  }

  private drawImpactRings(): void {
    const now = performance.now();
    const duration = 170;
    this.impactRings = this.impactRings.filter((impact) => now - impact.startedAt < duration);
    const { ctx } = this;
    for (const impact of this.impactRings) {
      const progress = Math.max(0, (now - impact.startedAt) / duration);
      const radius = 4 + progress * (8 + impact.strength * 10);
      ctx.beginPath();
      ctx.arc(impact.position.x, impact.position.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 244, 218, ${(1 - progress) * impact.strength * 0.6})`;
      ctx.lineWidth = 1.5 + impact.strength;
      ctx.stroke();
    }
  }

  /**
   * Black lacquered frame inspired by traditional tournament boards.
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
    ctx.fillStyle = '#050505';
    ctx.fillRect(outer, outer, size, size);
    ctx.restore();

    // Black enamel with a restrained satin highlight along the top edge.
    const base = ctx.createLinearGradient(0, outer, 0, inner);
    base.addColorStop(0, '#292929');
    base.addColorStop(0.08, '#111111');
    base.addColorStop(0.52, '#050505');
    base.addColorStop(0.94, '#171717');
    base.addColorStop(1, '#030303');
    ctx.fillStyle = base;
    ctx.fillRect(outer, outer, size, size);

    // Fine satin grain keeps the black rail from reading as a flat border.
    ctx.save();
    ctx.beginPath();
    ctx.rect(outer, outer, size, size);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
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

    // Slim silver edge line, as on a quality lacquered tournament board.
    ctx.strokeStyle = 'rgba(235,225,205,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(outer + 5, outer + 5, size - 10, size - 10);

    // Recessed inner lip separating the black frame from the playing face.
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-2, -2, BOARD_SIZE + 4, BOARD_SIZE + 4);
    ctx.strokeStyle = 'rgba(235,225,205,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-7, -7, BOARD_SIZE + 14, BOARD_SIZE + 14);

    // Small dark metal corner fasteners.
    for (const x of [outer + 18, inner - 18]) {
      for (const y of [outer + 18, inner - 18]) {
        const screw = ctx.createRadialGradient(x - 1.5, y - 1.5, 0.5, x, y, 5);
        screw.addColorStop(0, '#777777');
        screw.addColorStop(0.55, '#303030');
        screw.addColorStop(1, '#080808');
        ctx.fillStyle = screw;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x - 2, y);
        ctx.lineTo(x + 2, y);
        ctx.stroke();
      }
    }

    // Fine inner hairline separating frame from cushions.
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-0.5, -0.5, BOARD_SIZE + 1, BOARD_SIZE + 1);

    ctx.fillStyle = 'rgba(245,241,231,0.72)';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CODA  •  CARROM', BOARD_SIZE / 2, -FRAME_THICKNESS / 2);
  }

  /**
   * Cushion strips — the raised cream-coloured bumpers that run along
   * each side just inside the wooden frame. Drawn as strips with a
   * subtle gradient so they look slightly raised.
   */
  private drawCushions(): void {
    const { ctx } = this;
    const c = CUSHION_THICKNESS;

    // Cushion strips meet the angled pocket jaws at the physical mouth.
    const inset = POCKET_RADIUS;
    const stripColor = ctx.createLinearGradient(0, 0, 0, c);
    stripColor.addColorStop(0, '#693e24');
    stripColor.addColorStop(0.25, '#3d2418');
    stripColor.addColorStop(1, '#24150f');

    const drawStrip = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = stripColor;
      ctx.fillRect(x, y, w, h);
      // Top highlight.
      ctx.fillStyle = 'rgba(242,190,130,0.22)';
      ctx.fillRect(x, y, w, 1);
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
    vStrip.addColorStop(0, '#693e24');
    vStrip.addColorStop(0.25, '#3d2418');
    vStrip.addColorStop(1, '#24150f');
    const drawVStrip = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = vStrip;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(242,190,130,0.22)';
      ctx.fillRect(x, y, 1, h);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x + w - 1.5, y, 1.5, h);
    };
    drawVStrip(0, inset, c, BOARD_SIZE - inset * 2);
    drawVStrip(BOARD_SIZE - c, inset, c, BOARD_SIZE - inset * 2);

    // Short, rounded angled jaws shape the pocket mouth like a real board.
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = c * 0.72;
    ctx.strokeStyle = stripColor;
    for (const jaw of getPocketJawSegments()) {
      ctx.beginPath();
      ctx.moveTo(jaw.start.x, jaw.start.y);
      ctx.lineTo(jaw.end.x, jaw.end.y);
      ctx.stroke();

      const dx = jaw.end.x - jaw.start.x;
      const dy = jaw.end.y - jaw.start.y;
      const length = Math.hypot(dx, dy);
      const nx = -dy / length;
      const ny = dx / length;
      ctx.strokeStyle = 'rgba(242,190,130,0.2)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(jaw.start.x + nx * c * 0.2, jaw.start.y + ny * c * 0.2);
      ctx.lineTo(jaw.end.x + nx * c * 0.2, jaw.end.y + ny * c * 0.2);
      ctx.stroke();
      ctx.strokeStyle = stripColor;
      ctx.lineWidth = c * 0.72;
    }
    ctx.restore();
  }

  private drawPlayingSurface(): void {
    const { ctx } = this;
    const c = CUSHION_THICKNESS;
    // Playing area sits inside the cushion strips.
    const x0 = c;
    const y0 = c;
    const w = BOARD_SIZE - c * 2;
    const h = BOARD_SIZE - c * 2;

    // Warm sand coloured board face, matching the traditional tournament
    // boards in the reference.
    const grad = ctx.createRadialGradient(
      BOARD_SIZE / 2, BOARD_SIZE / 2, 40,
      BOARD_SIZE / 2, BOARD_SIZE / 2, BOARD_SIZE * 0.75,
    );
    grad.addColorStop(0, '#ffedc6');
    grad.addColorStop(0.55, '#f2dba8');
    grad.addColorStop(1, '#dfc18a');
    ctx.fillStyle = grad;
    ctx.fillRect(x0, y0, w, h);

    // Subtle wood grain lines.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, w, h);
    ctx.clip();
    ctx.strokeStyle = 'rgba(116, 76, 35, 0.045)';
    ctx.lineWidth = 0.8;
    for (let y = y0; y < y0 + h; y += 9) {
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
    ctx.strokeStyle = 'rgba(116, 76, 35, 0.018)';
    for (let i = -h; i < w; i += 22) {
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
    vig.addColorStop(1, 'rgba(60, 30, 5, 0.13)');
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
  private drawBaselines(activeBaselineY: number): void {
    const { ctx } = this;
    const gap = 7; // gap between the two parallel lines
    const endR = 11;
    const markerR = 8.5;
    const min = BASELINE_MIN_X;
    const max = BASELINE_MAX_X;

    for (const y of [BASELINE_TOP, BASELINE_BOTTOM]) {
      const active = y === activeBaselineY;
      ctx.strokeStyle = active ? 'rgba(156, 78, 18, 0.88)' : 'rgba(50, 28, 8, 0.6)';
      ctx.lineWidth = active ? 2.2 : 1.6;
      // Striker baselines run parallel to each short side of the board.
      for (const off of [-gap / 2, gap / 2]) {
        ctx.beginPath();
        ctx.moveTo(min, y + off);
        ctx.lineTo(max, y + off);
        ctx.stroke();
      }
      for (const x of [min, max]) this.drawBaselineMarker(x, y, markerR, endR, active);
    }

    // Side baselines are visible board markings, but muted and dashed so
    // players can see that only the two horizontal baselines are active.
    ctx.save();
    ctx.strokeStyle = 'rgba(73, 59, 39, 0.34)';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]);
    for (const x of [BASELINE_TOP, BASELINE_BOTTOM]) {
      for (const off of [-gap / 2, gap / 2]) {
        ctx.beginPath();
        ctx.moveTo(x + off, min);
        ctx.lineTo(x + off, max);
        ctx.stroke();
      }
      for (const y of [min, max]) this.drawInactiveBaselineMarker(x, y);
    }
    ctx.restore();

    // The defining square marking around the central play area.
    const inset = BOARD_SIZE * 0.2;
    const span = BOARD_SIZE - inset * 2;
    ctx.strokeStyle = 'rgba(91, 40, 31, 0.82)';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(inset, inset, span, span);

    // Lacquered red station dots at the four square corners.
    for (const x of [inset, BOARD_SIZE - inset]) {
      for (const y of [inset, BOARD_SIZE - inset]) {
        this.drawRedMarker(x, y, 11);
      }
    }
  }

  private drawBaselineMarker(
    x: number,
    y: number,
    markerRadius: number,
    trackRadius: number,
    active: boolean,
  ): void {
    const { ctx } = this;
    ctx.fillStyle = active ? '#c94d28' : '#a62420';
    ctx.beginPath();
    ctx.arc(x, y, markerRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(78,22,18,0.82)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = active ? 'rgba(190, 93, 30, 0.85)' : 'rgba(50, 28, 8, 0.72)';
    ctx.lineWidth = active ? 2 : 1.6;
    ctx.beginPath();
    ctx.arc(x, y, trackRadius, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawInactiveBaselineMarker(x: number, y: number): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(103, 79, 48, 0.32)';
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(73, 59, 39, 0.38)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 8.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  /**
   * A compass rose with an alternating red and ink-black eight-point star.
   */
  private drawCenterMarkings(): void {
    const { ctx } = this;
    const cx = BOARD_SIZE / 2;
    const cy = BOARD_SIZE / 2;
    const outerR = COIN_RADIUS * 6.3;
    const innerR = COIN_RADIUS * 3.7;
    const mark = 'rgba(72, 34, 29, 0.9)';

    ctx.strokeStyle = mark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // Alternating long and short points make the central compass star.
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 8;
      const radius = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(162, 41, 33, 0.16)';
    ctx.fill();
    ctx.strokeStyle = mark;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 4;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(156, 37, 31, 0.9)' : mark;
      ctx.lineWidth = i % 2 === 0 ? 2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * innerR * 0.18, cy + Math.sin(angle) * innerR * 0.18);
      ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
      ctx.stroke();
    }

    ctx.fillStyle = '#a62420';
    ctx.beginPath();
    ctx.arc(cx, cy, COIN_RADIUS * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = mark;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Four gently curled movement arrows in the open quadrants.
    this.drawCornerArrows();
  }

  private drawRedMarker(x: number, y: number, radius: number): void {
    const { ctx } = this;
    const marker = ctx.createRadialGradient(x - radius * 0.28, y - radius * 0.32, 1, x, y, radius);
    marker.addColorStop(0, '#d45a47');
    marker.addColorStop(0.55, '#a62420');
    marker.addColorStop(1, '#671915');
    ctx.fillStyle = marker;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60, 21, 16, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  /** Draws the four decorative arrow lines pointing at the centre. */
  private drawCornerArrows(): void {
    const { ctx } = this;
    const c = CUSHION_THICKNESS;
    const cx = BOARD_SIZE / 2;
    const cy = BOARD_SIZE / 2;
    // Curling arrows from each corner zone toward the centre of the board.
    const start = c + 62;
    const reach = c + 130;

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
      const dx = cx - corner.sx;
      const dy = cy - corner.sy;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const x1 = corner.sx;
      const y1 = corner.sy;
      const x2 = x1 + ux * (reach - start);
      const y2 = y1 + uy * (reach - start);
      const bend = (corner.dir === 1 ? 1 : -1) * 25;
      const controlX = (x1 + x2) / 2 - uy * bend;
      const controlY = (y1 + y2) / 2 + ux * bend;

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(controlX, controlY, x2, y2);
      ctx.stroke();

      // Arrowhead.
      const ah = 8;
      const ang = Math.atan2(y2 - controlY, x2 - controlX);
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
      this.drawDisc(coin.body.position.x, coin.body.position.y, COIN_RADIUS, coin.color, coin.body.angle);
    }
  }

  private drawStriker(striker: Striker): void {
    if (!striker.active) return;
    const { x, y } = striker.body.position;
    this.drawDisc(x, y, STRIKER_RADIUS, 'striker', striker.body.angle);
  }

  private drawDisc(
    x: number,
    y: number,
    r: number,
    kind: 'white' | 'black' | 'red' | 'striker',
    angle = 0,
  ): void {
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
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.32)';
    ctx.shadowBlur = Math.max(2, r * 0.18);
    ctx.shadowOffsetY = Math.max(1, r * 0.08);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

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

    // Fine upper bevel and a shallow rotating groove give each flat disc
    // thickness and make real angular motion visible without a texture map.
    ctx.strokeStyle = kind === 'black' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.48)';
    ctx.lineWidth = Math.max(0.8, r * 0.055);
    ctx.beginPath();
    ctx.arc(x, y, r - 1.5, -2.55, -0.55);
    ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = kind === 'black' ? 'rgba(255,255,255,0.17)' : 'rgba(65,38,18,0.2)';
    ctx.lineWidth = Math.max(0.7, r * 0.045);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, -1.05, 0.95);
    ctx.stroke();
    ctx.fillStyle = kind === 'black' ? 'rgba(255,255,255,0.24)' : 'rgba(75,43,22,0.22)';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.8, r * 0.075), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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

  private drawAimGuide(
    aim: AimInfo,
    targets: Array<{ position: { x: number; y: number }; pocketed?: boolean }>,
  ): void {
    const { ctx } = this;
    const { strikerPos, direction, power } = aim;
    const edgeDistance = this.distanceToBoardEdge(strikerPos, direction);
    const combinedRadius = STRIKER_RADIUS + COIN_RADIUS;
    let firstHit: { target: { position: { x: number; y: number } }; distance: number } | null = null;

    for (const target of targets) {
      if (target.pocketed) continue;
      const ox = target.position.x - strikerPos.x;
      const oy = target.position.y - strikerPos.y;
      const along = ox * direction.x + oy * direction.y;
      if (along <= 0) continue;
      const perpendicularSq = ox * ox + oy * oy - along * along;
      const radiusSq = combinedRadius * combinedRadius;
      if (perpendicularSq > radiusSq) continue;
      const distance = along - Math.sqrt(radiusSq - perpendicularSq);
      if (distance >= 0 && distance < edgeDistance && (!firstHit || distance < firstHit.distance)) {
        firstHit = { target, distance };
      }
    }

    const lineLength = firstHit?.distance ?? edgeDistance;
    const endX = strikerPos.x + direction.x * lineLength;
    const endY = strikerPos.y + direction.y * lineLength;

    ctx.save();
    ctx.strokeStyle = firstHit ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = firstHit ? 2.4 : 1.8;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(strikerPos.x, strikerPos.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    if (firstHit) {
      const hitCenterX = endX;
      const hitCenterY = endY;
      const nx = firstHit.target.position.x - hitCenterX;
      const ny = firstHit.target.position.y - hitCenterY;
      const normalLength = Math.hypot(nx, ny) || 1;
      const outX = nx / normalLength;
      const outY = ny / normalLength;
      const pathStart = {
        x: firstHit.target.position.x + outX * (COIN_RADIUS + 2),
        y: firstHit.target.position.y + outY * (COIN_RADIUS + 2),
      };

      ctx.setLineDash([4, 7]);
      ctx.strokeStyle = `rgba(245, 168, 48, ${0.46 + power * 0.34})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pathStart.x, pathStart.y);
      ctx.lineTo(pathStart.x + outX * 145, pathStart.y + outY * 145);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(245, 168, 48, 0.78)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(firstHit.target.position.x, firstHit.target.position.y, COIN_RADIUS + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Power arc around the striker.
    const arcRadius = STRIKER_RADIUS + 8;
    ctx.strokeStyle = `rgba(245, 158, 11, ${0.4 + power * 0.6})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(strikerPos.x, strikerPos.y, arcRadius, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();
  }

  private distanceToBoardEdge(
    origin: { x: number; y: number },
    direction: { x: number; y: number },
  ): number {
    const distances: number[] = [];
    if (direction.x > 0) distances.push((BOARD_SIZE - origin.x) / direction.x);
    else if (direction.x < 0) distances.push(-origin.x / direction.x);
    if (direction.y > 0) distances.push((BOARD_SIZE - origin.y) / direction.y);
    else if (direction.y < 0) distances.push(-origin.y / direction.y);
    return Math.max(0, Math.min(...distances.filter((distance) => distance >= 0)));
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
