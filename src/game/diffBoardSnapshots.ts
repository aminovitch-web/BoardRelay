import type {
  BoardSnapshot,
  CaptureEvent,
  MoveEvent,
  PieceState,
} from "./types.js";
import { copyPieceState } from "./boardSnapshot.js";

export interface NoBoardChange {
  readonly kind: "none";
}

export interface ResyncBoardDiff {
  readonly kind: "resync";
  readonly reason: "ambiguous-transition" | "invalid-snapshot";
  readonly removed: readonly PieceState[];
  readonly added: readonly PieceState[];
}

export type BoardDiffResult = NoBoardChange | MoveEvent | CaptureEvent | ResyncBoardDiff;

function samePiece(left: PieceState, right: PieceState): boolean {
  return left.color === right.color && left.type === right.type;
}

function indexBySquare(snapshot: BoardSnapshot): Map<PieceState["square"], PieceState> {
  return new Map(snapshot.pieces.map((piece) => [piece.square, piece]));
}

function hasDuplicateSquare(snapshot: BoardSnapshot): boolean {
  return new Set(snapshot.pieces.map((piece) => piece.square)).size !== snapshot.pieces.length;
}

function changedPieces(
  previous: BoardSnapshot,
  current: BoardSnapshot,
): { readonly removed: PieceState[]; readonly added: PieceState[] } {
  const previousBySquare = indexBySquare(previous);
  const currentBySquare = indexBySquare(current);
  const squares = new Set([...previousBySquare.keys(), ...currentBySquare.keys()]);
  const removed: PieceState[] = [];
  const added: PieceState[] = [];

  for (const square of squares) {
    const before = previousBySquare.get(square);
    const after = currentBySquare.get(square);
    if (before !== undefined && after !== undefined && samePiece(before, after)) continue;
    if (before !== undefined) removed.push(copyPieceState(before));
    if (after !== undefined) added.push(copyPieceState(after));
  }

  return { removed, added };
}

export function diffBoardSnapshots(
  previous: BoardSnapshot,
  current: BoardSnapshot,
): BoardDiffResult {
  if (hasDuplicateSquare(previous) || hasDuplicateSquare(current)) {
    return {
      kind: "resync",
      reason: "invalid-snapshot",
      removed: [],
      added: [],
    };
  }

  const { removed, added } = changedPieces(previous, current);

  if (removed.length === 0 && added.length === 0) return { kind: "none" };

  const from = removed[0];
  const to = added[0];
  if (
    removed.length === 1
    && added.length === 1
    && from !== undefined
    && to !== undefined
    && samePiece(from, to)
    && from.square !== to.square
  ) {
    return {
      kind: "move",
      color: to.color,
      piece: to.type,
      from: from.square,
      to: to.square,
    };
  }

  if (removed.length === 2 && added.length === 1 && to !== undefined) {
    const attackers = removed.filter(
      (piece) => samePiece(piece, to) && piece.square !== to.square,
    );
    const attacker = attackers[0];
    const victims = removed.filter((piece) => piece !== attacker);
    const victim = victims[0];

    if (
      attackers.length === 1
      && victims.length === 1
      && attacker !== undefined
      && victim !== undefined
      && victim.square === to.square
      && victim.color !== attacker.color
    ) {
      return {
        kind: "capture",
        color: to.color,
        piece: to.type,
        from: attacker.square,
        to: to.square,
        captured: {
          color: victim.color,
          piece: victim.type,
          square: victim.square,
        },
      };
    }
  }

  return {
    kind: "resync",
    reason: "ambiguous-transition",
    removed,
    added,
  };
}
