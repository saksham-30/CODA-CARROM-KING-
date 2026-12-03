import type { ActivePlayer, Coin, GamePhase } from '../types';
import type { GameMode } from 'codacarrom-shared';
import { COINS_PER_TEAM, PIECE_SCORE, POCKET_CAPTURE_RADIUS, POCKETS, QUEEN_SCORE } from '../config';

/**
 * Resolutions returned from {@link RuleEngine.finalizeTurn} so the
 * game orchestrator can apply physics side-effects (returning coins).
 */
export interface TurnResolution {
  /** True if the queen must be returned to the board (not covered). */
  returnQueen: boolean;
  /** Player whose pocketed coin should be returned as a foul penalty. */
  returnCoinFor: ActivePlayer | null;
  /** True if the game has ended. */
  gameOver: boolean;
  /** Winning player, if the game is over. */
  winner: ActivePlayer | null;
}

/**
 * Encodes the carrom scoring rules for local practice mode.
 * - Pocketing your own colour scores a point and keeps your turn.
 * - Pocketing the queen scores extra but must be "covered" by pocketing
 *   one of your own coins in the same turn; otherwise it is returned.
 * - Pocketing the opponent's coin or the striker is a foul (lose turn,
 *   and a previously pocketed opponent coin is returned as penalty).
 *
 * This is a simplified rule set tuned for a satisfying single-device
 * practice experience, not a full tournament ruleset.
 */
export class RuleEngine {
  whiteScore = 0;
  blackScore = 0;
  whitePocketed = 0;
  blackPocketed = 0;
  queenPocketed = false;
  /** Latches once the queen is legally covered during practice. */
  queenCovered = false;
  /** Whether the queen still needs a covering coin this turn or next. */
  private queenNeedsCover = false;
  phase: GamePhase = 'aiming';
  activePlayer: ActivePlayer = 'white';
  constructor(readonly mode: GameMode = 'classic') {}
  /** True if a foul occurred this turn (e.g. striker pocketed). */
  private foulThisTurn = false;
  /** True if the active player pocketed their own coin this turn. */
  private pocketedOwnThisTurn = false;
  /** True if the queen was pocketed this turn (used for cover logic). */
  private queenPocketedThisTurn = false;

  /** Returns coins currently overlapping a pocket (not yet marked pocketed). */
  detectPockets(coins: Coin[]): Coin[] {
    const pocketed: Coin[] = [];
    for (const coin of coins) {
      if (coin.pocketed) continue;
      const { x, y } = coin.body.position;
      for (const p of POCKETS) {
        // Capture radius is slightly smaller than the visible hole (rim
        // lip): a coin must genuinely tip in, not just graze the edge.
        if (Math.hypot(x - p.x, y - p.y) < POCKET_CAPTURE_RADIUS) {
          pocketed.push(coin);
          break;
        }
      }
    }
    return pocketed;
  }

  /** Returns true if the striker body is inside a pocket. */
  isStrikerPocketed(strikerPos: { x: number; y: number }): boolean {
    for (const p of POCKETS) {
      if (Math.hypot(strikerPos.x - p.x, strikerPos.y - p.y) < POCKET_CAPTURE_RADIUS) {
        return true;
      }
    }
    return false;
  }

  /** Apply the result of a coin being pocketed. */
  onCoinPocketed(coin: Coin): void {
    const own = this.activePlayer;
    const opponent: ActivePlayer = own === 'white' ? 'black' : 'white';

    if (this.mode === 'freestyle') {
      const points = coin.color === 'red' ? QUEEN_SCORE : PIECE_SCORE;
      if (coin.color === 'red') this.queenPocketed = true;
      if (own === 'white') {
        this.whiteScore += points;
        this.whitePocketed += 1;
      } else {
        this.blackScore += points;
        this.blackPocketed += 1;
      }
      this.pocketedOwnThisTurn = true;
      return;
    }

    if (coin.color === 'red') {
      this.queenPocketed = true;
      this.queenNeedsCover = true;
      this.queenPocketedThisTurn = true;
    } else if (coin.color === own) {
      this.addScore(own, PIECE_SCORE);
      this.pocketedOwnThisTurn = true;
      if (this.queenNeedsCover) {
        // Queen covered — award queen points.
        this.addScore(own, QUEEN_SCORE);
        this.queenNeedsCover = false;
        this.queenCovered = true;
      }
    } else if (coin.color === opponent) {
      this.foulThisTurn = true;
    }
  }

  onStrikerPocketed(): void {
    this.foulThisTurn = true;
  }

  /**
   * Decide the next player once all pieces have settled and return a
   * resolution describing any physics side-effects (returning the
   * queen or a foul-penalty coin) and whether the game ended.
   */
  finalizeTurn(): TurnResolution {
    const own = this.activePlayer;
    const opponent: ActivePlayer = own === 'white' ? 'black' : 'white';

    let returnQueen = false;
    let returnCoinFor: ActivePlayer | null = null;

    // Queen not covered this turn — send it back to the centre.
    if (this.mode === 'classic' && this.queenPocketedThisTurn && this.queenNeedsCover) {
      returnQueen = true;
      this.queenPocketed = false;
      this.queenNeedsCover = false;
    }

    // Foul penalty: return one of the fouler's own pocketed coins.
    if (this.foulThisTurn) {
      returnCoinFor = own;
    }

    // Determine turn continuation.
    if (this.foulThisTurn) {
      this.activePlayer = opponent;
    } else if (this.pocketedOwnThisTurn || this.queenNeedsCover) {
      // Pocketed own coin (or queen needs covering next turn): keep turn.
    } else {
      this.activePlayer = opponent;
    }

    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;
    this.queenPocketedThisTurn = false;
    this.phase = 'aiming';

    const winner = this.determineWinner();
    const gameOver = this.mode === 'freestyle'
      ? this.whitePocketed + this.blackPocketed >= COINS_PER_TEAM * 2 + 1
      : winner !== null;
    if (gameOver) {
      this.phase = 'finished';
    }

    return { returnQueen, returnCoinFor, gameOver, winner };
  }

  /**
   * Determine the winner. A player wins by pocketing all of their own
   * coins. If both are out simultaneously the higher score wins; a tie
   * leaves no winner (draw).
   */
  private determineWinner(): ActivePlayer | null {
    if (this.mode === 'freestyle') {
      if (this.whitePocketed + this.blackPocketed < COINS_PER_TEAM * 2 + 1) return null;
      if (this.whiteScore > this.blackScore) return 'white';
      if (this.blackScore > this.whiteScore) return 'black';
      return null;
    }
    const whiteDone = this.whitePocketed >= COINS_PER_TEAM;
    const blackDone = this.blackPocketed >= COINS_PER_TEAM;
    if (whiteDone && blackDone) {
      if (this.whiteScore > this.blackScore) return 'white';
      if (this.blackScore > this.whiteScore) return 'black';
      return null; // draw
    }
    if (whiteDone) return 'white';
    if (blackDone) return 'black';
    return null;
  }

  /** True when all coins of both colours are pocketed. */
  isGameOver(): boolean {
    return this.mode === 'freestyle'
      ? this.whitePocketed + this.blackPocketed >= COINS_PER_TEAM * 2 + 1
      : this.whitePocketed >= COINS_PER_TEAM && this.blackPocketed >= COINS_PER_TEAM;
  }

  reset(): void {
    this.whiteScore = 0;
    this.blackScore = 0;
    this.whitePocketed = 0;
    this.blackPocketed = 0;
    this.queenPocketed = false;
    this.queenCovered = false;
    this.queenNeedsCover = false;
    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;
    this.queenPocketedThisTurn = false;
    this.activePlayer = 'white';
    this.phase = 'aiming';
  }

  /** Start a fresh rack while retaining the practice score and active side. */
  rerack(): void {
    this.whitePocketed = 0;
    this.blackPocketed = 0;
    this.queenPocketed = false;
    this.queenCovered = false;
    this.queenNeedsCover = false;
    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;
    this.queenPocketedThisTurn = false;
    this.phase = 'aiming';
  }

  private addScore(player: ActivePlayer, points: number): void {
    if (player === 'white') {
      this.whiteScore += points;
      if (points === PIECE_SCORE) this.whitePocketed += 1;
    } else {
      this.blackScore += points;
      if (points === PIECE_SCORE) this.blackPocketed += 1;
    }
  }
}
