import { Chess } from "./chessJs.js";
import type { ChessJsMove } from "./chessJs.js";
import type { CommittedChessMove } from "./chessTypes.js";
import type { BoardSnapshot } from "../game/types.js";
export interface LegalTransitionCandidate {
    readonly move: CommittedChessMove;
    readonly fenAfter: string;
    readonly board: BoardSnapshot;
}
export type CandidateSelection = {
    readonly kind: "no-match";
} | {
    readonly kind: "unique-match";
    readonly candidate: LegalTransitionCandidate;
} | {
    readonly kind: "ambiguous";
    readonly candidates: readonly LegalTransitionCandidate[];
};
export type LegalTransitionMatch = {
    readonly kind: "unchanged";
} | {
    readonly kind: "unique-match";
    readonly candidate: LegalTransitionCandidate;
} | {
    readonly kind: "no-match";
    readonly legalCandidateCount: number;
} | {
    readonly kind: "ambiguous";
    readonly candidates: readonly LegalTransitionCandidate[];
    readonly legalCandidateCount: number;
};
export declare function toCommittedChessMove(move: ChessJsMove): CommittedChessMove;
export declare function selectMatchingCandidates(observed: BoardSnapshot, candidates: readonly LegalTransitionCandidate[]): CandidateSelection;
export declare function findMatchingLegalTransition(chess: Chess, observed: BoardSnapshot): LegalTransitionMatch;
