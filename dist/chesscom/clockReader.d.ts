import type { Color } from "../game/types.js";
export interface ClockSnapshot {
    readonly white: string | null;
    readonly black: string | null;
    readonly activeColor: Color | null;
    readonly timestamp: number;
}
export declare function readClockColor(element: Element | null): Color | null;
export declare function readClocks(root: ParentNode, timestamp?: number): ClockSnapshot;
