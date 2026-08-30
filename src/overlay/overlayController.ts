import { consoleLogger, type Logger } from "../diagnostics/logger.js";
import { APP_MODES, type AppMode } from "../engine/engineTypes.js";
import { parseAppMode } from "../engine/modeGuard.js";
import type {
  BoardRelayOverlayController,
  BoardRelayOverlayControllerOptions,
  BoardRelayOverlayViewModel,
} from "./overlayTypes.js";

const OVERLAY_ROOT = "data-boardrelay-overlay";
const OVERLAY_FIELD = "data-boardrelay-field";

function display(value: string | number | null): string {
  return value === null ? "unavailable" : String(value);
}

function truncateFen(fen: string | null): string {
  if (fen === null) return "unavailable";
  return fen.length <= 48 ? fen : `${fen.slice(0, 45)}…`;
}

function engineScore(viewModel: BoardRelayOverlayViewModel): string {
  if (viewModel.engine.modeBlocked) {
    return `blocked (${viewModel.engine.blockedReason ?? "unavailable"})`;
  }
  if (viewModel.engine.scoreMate !== null) {
    return `mate ${viewModel.engine.scoreMate}`;
  }
  if (viewModel.engine.scoreCp !== null) {
    return `cp ${viewModel.engine.scoreCp}`;
  }
  return "unavailable";
}

function engineBestmove(viewModel: BoardRelayOverlayViewModel): string {
  if (viewModel.engine.modeBlocked) {
    return `blocked (${viewModel.engine.blockedReason ?? "unavailable"})`;
  }
  return display(viewModel.engine.bestmove);
}

function enginePv(viewModel: BoardRelayOverlayViewModel): string {
  if (viewModel.engine.modeBlocked) {
    return `blocked (${viewModel.engine.blockedReason ?? "unavailable"})`;
  }
  return viewModel.engine.pv.length === 0
    ? "unavailable"
    : viewModel.engine.pv.join(" ");
}

function engineStatus(viewModel: BoardRelayOverlayViewModel): string {
  if (viewModel.engine.modeBlocked) {
    return `BLOCKED (${viewModel.engine.blockedReason ?? "unavailable"})`;
  }
  return viewModel.engine.status.toUpperCase().replaceAll("-", " ");
}

function fieldValue(
  key: string,
  viewModel: BoardRelayOverlayViewModel,
): string {
  switch (key) {
    case "connection":
      return viewModel.connection;
    case "game":
      return viewModel.game.detected ? `detected (${viewModel.game.gameId ?? "unavailable"})` : "unavailable";
    case "local-color":
      return display(viewModel.localColor);
    case "turn":
      return display(viewModel.turn);
    case "clock":
      return `local ${display(viewModel.clocks.localTime)} | opponent ${display(viewModel.clocks.opponentTime)}`;
    case "chess-state":
      return viewModel.chess.status;
    case "history":
      return display(viewModel.chess.historyLength);
    case "fen":
      return truncateFen(viewModel.chess.fen);
    case "reconstruction":
      return viewModel.reconstruction;
    case "engine-status":
      return engineStatus(viewModel);
    case "engine-analysis-id":
      return display(viewModel.engine.analysisId);
    case "engine-position-id":
      return display(viewModel.engine.positionId);
    case "engine-depth":
      return display(viewModel.engine.depth);
    case "engine-score":
      return engineScore(viewModel);
    case "engine-bestmove":
      return engineBestmove(viewModel);
    case "engine-pv":
      return enginePv(viewModel);
    default:
      return "unavailable";
  }
}

function row(
  document: Document,
  label: string,
  field: string,
): {
  readonly container: HTMLDivElement;
  readonly value: HTMLSpanElement;
} {
  const container = document.createElement("div");
  const labelNode = document.createElement("strong");
  const valueNode = document.createElement("span");
  container.style.display = "grid";
  container.style.gridTemplateColumns = "92px 1fr";
  container.style.columnGap = "8px";
  labelNode.textContent = `${label}:`;
  valueNode.setAttribute(OVERLAY_FIELD, field);
  container.append(labelNode, valueNode);
  return { container, value: valueNode };
}

function createModeSelector(
  document: Document,
  onModeChange: BoardRelayOverlayControllerOptions["onModeChange"],
): {
  readonly container: HTMLDivElement;
  readonly select: HTMLSelectElement;
  apply(mode: AppMode): void;
} {
  const container = document.createElement("div");
  const labelNode = document.createElement("strong");
  const select = document.createElement("select");
  let currentMode: AppMode = "HUMAN_LIVE";

  container.style.display = "grid";
  container.style.gridTemplateColumns = "92px 1fr";
  container.style.columnGap = "8px";
  labelNode.textContent = "Mode:";
  select.setAttribute(OVERLAY_FIELD, "mode");
  select.style.background = "rgba(17, 24, 39, 0.94)";
  select.style.color = "inherit";
  select.style.border = "1px solid rgba(255,255,255,0.25)";
  select.style.borderRadius = "4px";
  select.style.padding = "1px 4px";
  select.style.font = "inherit";

  for (const mode of APP_MODES) {
    const option = document.createElement("option");
    option.value = mode;
    option.textContent = mode;
    select.append(option);
  }

  select.addEventListener("change", () => {
    const requestedMode = parseAppMode(select.value);
    if (requestedMode === null) {
      select.value = currentMode;
      return;
    }

    const appliedMode = onModeChange?.(requestedMode);
    const resolvedMode = appliedMode === undefined
      ? requestedMode
      : parseAppMode(appliedMode);

    if (resolvedMode === null) {
      select.value = currentMode;
      return;
    }

    currentMode = resolvedMode;
    select.value = resolvedMode;
  });

  container.append(labelNode, select);

  return {
    container,
    select,
    apply(mode: AppMode): void {
      currentMode = mode;
      select.value = mode;
    },
  };
}

export function createBoardRelayOverlayController(
  document: Document,
  logger: Logger = consoleLogger,
  options: BoardRelayOverlayControllerOptions = {},
): BoardRelayOverlayController {
  const existing = document.querySelector(`[${OVERLAY_ROOT}="root"]`);
  if (existing !== null) {
    existing.remove();
  }

  const root = document.createElement("section");
  const header = document.createElement("div");
  const title = document.createElement("strong");
  const titleRow = document.createElement("div");
  const toggle = document.createElement("button");
  const details = document.createElement("div");
  const fields = new Map<string, HTMLElement>();
  const modeSelector = createModeSelector(document, options.onModeChange);

  root.setAttribute(OVERLAY_ROOT, "root");
  root.setAttribute("aria-live", "polite");
  root.style.position = "fixed";
  root.style.top = "12px";
  root.style.right = "12px";
  root.style.zIndex = "2147483647";
  root.style.maxWidth = "340px";
  root.style.padding = "10px";
  root.style.border = "1px solid rgba(255,255,255,0.18)";
  root.style.borderRadius = "8px";
  root.style.background = "rgba(17, 24, 39, 0.94)";
  root.style.color = "#f9fafb";
  root.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  root.style.fontSize = "12px";
  root.style.lineHeight = "1.35";
  root.style.boxShadow = "0 8px 24px rgba(0,0,0,0.35)";

  header.style.display = "flex";
  header.style.alignItems = "center";
  header.style.justifyContent = "space-between";
  header.style.marginBottom = "8px";

  titleRow.style.display = "grid";
  titleRow.style.rowGap = "6px";

  title.textContent = "BoardRelay";
  toggle.type = "button";
  toggle.textContent = "−";
  toggle.style.border = "1px solid rgba(255,255,255,0.25)";
  toggle.style.background = "transparent";
  toggle.style.color = "inherit";
  toggle.style.borderRadius = "4px";
  toggle.style.cursor = "pointer";
  toggle.style.padding = "0 6px";

  details.setAttribute(OVERLAY_ROOT, "details");
  details.style.display = "grid";
  details.style.rowGap = "4px";

  for (const [label, field] of [
    ["Connection", "connection"],
    ["Game", "game"],
    ["Local color", "local-color"],
    ["Turn", "turn"],
    ["Clock", "clock"],
    ["Chess state", "chess-state"],
    ["History", "history"],
    ["FEN", "fen"],
    ["Reconstruction", "reconstruction"],
    ["Engine", "engine-status"],
    ["analysisId", "engine-analysis-id"],
    ["positionId", "engine-position-id"],
    ["Depth", "engine-depth"],
    ["Eval", "engine-score"],
    ["bestmove", "engine-bestmove"],
    ["PV", "engine-pv"],
  ] as const) {
    const created = row(document, label, field);
    fields.set(field, created.value);
    details.append(created.container);
  }

  toggle.addEventListener("click", () => {
    details.hidden = !details.hidden;
    toggle.textContent = details.hidden ? "+" : "−";
  });

  titleRow.append(title, modeSelector.container);
  header.append(titleRow, toggle);
  root.append(header, details);
  (document.body ?? document.documentElement).append(root);

  return {
    update(viewModel): void {
      try {
        modeSelector.apply(viewModel.mode);
        for (const [field, element] of fields) {
          element.textContent = fieldValue(field, viewModel);
        }
        const fen = fields.get("fen");
        if (fen !== undefined) {
          if (viewModel.chess.fen === null) fen.removeAttribute("title");
          else fen.setAttribute("title", viewModel.chess.fen);
        }
      } catch (cause) {
        logger.error(`Overlay render failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        throw cause;
      }
    },
    dispose(): void {
      root.remove();
    },
  };
}

export type { BoardRelayOverlayController };
