import type { Color } from "../game/types.js";
export type PlayerPosition = "top" | "bottom";
export type AuthenticatedIdentityUnavailableReason = "authenticated-member-link-not-found" | "authenticated-member-link-invalid" | "authenticated-member-links-conflict";
export type AuthenticatedIdentity = {
    readonly kind: "available";
    readonly username: string;
    readonly source: "sidebar-member-link";
} | {
    readonly kind: "unavailable";
    readonly reason: AuthenticatedIdentityUnavailableReason;
};
export type PlayerContextUnavailableReason = AuthenticatedIdentityUnavailableReason | "authenticated-player-not-found" | "authenticated-player-ambiguous";
export interface PlayerIdentity {
    readonly username: string | null;
    readonly position: PlayerPosition | null;
    readonly color: Color | null;
    readonly rating: number | null;
}
export type PlayerContextMismatch = {
    readonly kind: "ambiguous-clock-color";
    readonly position: PlayerPosition;
} | {
    readonly kind: "positional-clock-conflict";
    readonly position: PlayerPosition;
    readonly colors: readonly Color[];
} | {
    readonly kind: "position-color-conflict";
    readonly position: "both";
    readonly topColor: Color;
    readonly bottomColor: Color;
};
export interface PlayerContext {
    readonly authenticated: AuthenticatedIdentity;
    readonly local: PlayerIdentity;
    readonly opponent: PlayerIdentity;
    readonly unavailableReason: PlayerContextUnavailableReason | null;
    readonly mismatches: readonly PlayerContextMismatch[];
    readonly timestamp: number;
}
export declare function readAuthenticatedIdentity(root: ParentNode): AuthenticatedIdentity;
export declare function readPlayerContext(root: ParentNode, timestamp?: number): PlayerContext;
