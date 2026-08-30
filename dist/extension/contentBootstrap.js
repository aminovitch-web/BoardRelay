import { ChessComOnlineLifecycle } from "./ChessComOnlineLifecycle.js";
const activeControllers = new WeakMap();
const cleanupPendingControllers = new WeakSet();
const defaultLifecycleFactory = (root) => (new ChessComOnlineLifecycle({ root }));
export function startBoardRelayContentScript(root, factory = defaultLifecycleFactory) {
    const existing = activeControllers.get(root);
    if (existing !== undefined) {
        if (!cleanupPendingControllers.has(existing))
            return existing;
        if (!existing.stop()) {
            throw new Error("BoardRelay content lifecycle cleanup is still pending");
        }
        activeControllers.delete(root);
        cleanupPendingControllers.delete(existing);
    }
    const controller = factory(root);
    if (!controller.start()) {
        if (!controller.stop()) {
            activeControllers.set(root, controller);
            cleanupPendingControllers.add(controller);
        }
        throw new Error("BoardRelay content lifecycle failed to start");
    }
    activeControllers.set(root, controller);
    return controller;
}
export function stopBoardRelayContentScript(root) {
    const controller = activeControllers.get(root);
    if (controller === undefined)
        return false;
    const stopped = controller.stop();
    if (stopped) {
        activeControllers.delete(root);
        cleanupPendingControllers.delete(controller);
    }
    return stopped;
}
//# sourceMappingURL=contentBootstrap.js.map