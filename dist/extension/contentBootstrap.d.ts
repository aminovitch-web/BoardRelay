export interface ContentLifecycleController {
    start(): boolean;
    stop(): boolean;
}
export type ContentLifecycleFactory = (root: ParentNode & Node) => ContentLifecycleController;
export declare function startBoardRelayContentScript(root: ParentNode & Node, factory?: ContentLifecycleFactory): ContentLifecycleController;
export declare function stopBoardRelayContentScript(root: ParentNode & Node): boolean;
