export interface Logger {
    debug(message: string): void;
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
}
export interface DiagnosticConsole {
    debug(message: string): void;
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
}
export declare function createConsoleLogger(now?: () => number, output?: DiagnosticConsole): Logger;
export declare const consoleLogger: Logger;
