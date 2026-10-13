import type { AimInfo } from '../types';

export interface StrikeCallbacks {
  /** Fired continuously while the player is aiming. */
  onAim: (aim: AimInfo) => void;
  /** Fired when the player releases a shot. */
  onShoot: (direction: { x: number; y: number }, power: number) => void;
  /** Fired when the player taps to reposition the striker. */
  onReposition: (x: number) => void;
  /** Fired when aiming ends (shot or cancelled). */
  onAimEnd: () => void;
}

/**
 * Translates pointer input (mouse + touch) into aim, power, and shot
 * events. Uses the slingshot model: dragging backward from the striker
 * aims the shot in the opposite direction, with power proportional to
 * drag distance. A quick tap repositions the striker on its baseline.
 */
export class StrikeController {
  private aiming = false;
  private startPos: { x: number; y: number } | null = null;
  private currentPos: { x: number; y: number } | null = null;
  private moved = false;
  private strikerPos: { x: number; y: number } = { x: 0, y: 0 };

  /** Maximum drag distance that maps to full power. */
  private readonly maxDrag = 180;
  /** Movement below this count as a tap (for striker repositioning). */
  private readonly tapThreshold = 8;

  constructor(
    private canvas: HTMLCanvasElement,
    private cb: StrikeCallbacks,
    private clientToBoard: (clientX: number, clientY: number) => { x: number; y: number },
  ) {}

  setStrikerPos(pos: { x: number; y: number }): void {
    this.strikerPos = pos;
  }

  /** Attach pointer listeners; returns a cleanup function. */
  attach(): () => void {
    const down = (e: PointerEvent) => this.onDown(e);
    const move = (e: PointerEvent) => this.onMove(e);
    const up = (e: PointerEvent) => this.onUp(e);

    this.canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    this.canvas.style.touchAction = 'none';

    return () => {
      this.canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }

  private onDown(e: PointerEvent): void {
    const pos = this.toBoard(e);
    this.startPos = pos;
    this.currentPos = pos;
    this.moved = false;
    this.aiming = true;
  }

  private onMove(e: PointerEvent): void {
    if (!this.aiming || !this.startPos) return;
    this.currentPos = this.toBoard(e);
    const dx = this.currentPos.x - this.startPos.x;
    const dy = this.currentPos.y - this.startPos.y;
    if (Math.hypot(dx, dy) > this.tapThreshold) {
      this.moved = true;
    }
    this.cb.onAim(this.computeAim());
  }

  private onUp(_e: PointerEvent): void {
    if (!this.aiming) return;
    const aim = this.computeAim();

    if (!this.moved) {
      // Tap — reposition the striker to the tapped X.
      this.cb.onReposition(this.startPos!.x);
    } else if (aim.power > 0.02) {
      this.cb.onShoot(aim.direction, aim.power);
    }

    this.aiming = false;
    this.startPos = null;
    this.currentPos = null;
    this.cb.onAimEnd();
  }

  private computeAim(): AimInfo {
    const s = this.strikerPos;
    const c = this.currentPos ?? s;
    // Slingshot: shot direction is opposite to the drag.
    let dx = s.x - c.x;
    let dy = s.y - c.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.001) {
      dx = 0;
      dy = -1;
    } else {
      dx /= dist;
      dy /= dist;
    }
    const power = Math.min(1, dist / this.maxDrag);
    return { strikerPos: { ...s }, direction: { x: dx, y: dy }, power };
  }

  private toBoard(e: PointerEvent): { x: number; y: number } {
    return this.clientToBoard(e.clientX, e.clientY);
  }
}
