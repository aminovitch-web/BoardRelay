export interface GameContextDiagnostic {
    readonly url: string;
    readonly boardInstance: number;
    readonly observerInstance: number;
    readonly observerAgeMs: number;
}
export declare function extractChessComGameId(value: string): string | null;
export declare function formatGameContext(context: GameContextDiagnostic): string;
