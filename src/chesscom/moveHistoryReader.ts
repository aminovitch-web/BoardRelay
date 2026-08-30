import type {
  MoveHistoryPly,
  MoveHistorySnapshotReason,
  MoveHistoryStatus,
} from "../chess/moveHistoryTypes.js";
import { SELECTORS } from "./selectors.js";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const MAIN_LINE_NODE_PATTERN = /^0-(0|[1-9]\d*)$/u;
const SUPPORTED_FIGURINES = new Set(["K", "Q", "R", "B", "N"]);
const MOVE_HISTORY_SOURCE = "chesscom-dom-move-list";

export interface MoveHistoryObserverSnapshot {
  readonly status: MoveHistoryStatus;
  readonly completeFromStart: boolean;
  readonly reason: MoveHistorySnapshotReason | null;
  readonly source: typeof MOVE_HISTORY_SOURCE;
  readonly timestamp: number;
  readonly plies: readonly MoveHistoryPly[];
}

interface ParsedMainLineNode {
  readonly zeroBasedPlyIndex: number;
}

type CreatePlyResult =
  | {
      readonly kind: "ok";
      readonly ply: MoveHistoryPly;
    }
  | {
      readonly kind: "start-missing" | "malformed";
    };

function snapshot(
  status: MoveHistoryStatus,
  timestamp: number,
  options: {
    readonly completeFromStart: boolean;
    readonly reason: MoveHistorySnapshotReason | null;
    readonly plies?: readonly MoveHistoryPly[];
  },
): MoveHistoryObserverSnapshot {
  return {
    status,
    completeFromStart: options.completeFromStart,
    reason: options.reason,
    source: MOVE_HISTORY_SOURCE,
    timestamp,
    plies: options.plies ?? [],
  };
}

function parseMainLineNode(value: string | null): ParsedMainLineNode | null {
  if (value === null) return null;
  const match = MAIN_LINE_NODE_PATTERN.exec(value.trim());
  if (match === null) return null;
  const zeroBasedPlyIndex = Number.parseInt(match[1] ?? "", 10);
  return Number.isSafeInteger(zeroBasedPlyIndex)
    ? { zeroBasedPlyIndex }
    : null;
}

function normalizeSan(text: string): string {
  return text.replace(/\s+/gu, "");
}

function readSanContent(content: Element): string | null {
  const childNodes = Array.from(content.childNodes ?? []);
  if (childNodes.length === 0) {
    const normalized = normalizeSan(content.textContent ?? "");
    return normalized.length === 0 ? null : normalized;
  }

  const parts: string[] = [];
  for (const child of childNodes) {
    if (child.nodeType === TEXT_NODE) {
      parts.push(child.textContent ?? "");
      continue;
    }
    if (child.nodeType !== ELEMENT_NODE) return null;

    const figurine = (child as Element).getAttribute("data-figurine");
    if (figurine === null) return null;
    if (!SUPPORTED_FIGURINES.has(figurine)) return null;
    parts.push(figurine);
  }

  const normalized = normalizeSan(parts.join(""));
  return normalized.length === 0 ? null : normalized;
}

function createPly(
  node: Element,
  expectedZeroBasedPlyIndex: number,
  moveNumber: number,
  color: "white" | "black",
): CreatePlyResult {
  const parsedNode = parseMainLineNode(node.getAttribute("data-node"));
  if (parsedNode === null) return { kind: "malformed" };
  if (parsedNode.zeroBasedPlyIndex !== expectedZeroBasedPlyIndex) {
    return {
      kind: expectedZeroBasedPlyIndex === 0 ? "start-missing" : "malformed",
    };
  }

  const content = node.querySelector(SELECTORS.MOVE_HISTORY_CONTENT);
  if (content === null) return { kind: "malformed" };
  const notation = readSanContent(content);
  if (notation === null) return { kind: "malformed" };

  return {
    kind: "ok",
    ply: {
      plyIndex: expectedZeroBasedPlyIndex + 1,
      moveNumber,
      color,
      notation,
    },
  };
}

export function readMoveHistory(
  root: ParentNode,
  timestamp: number,
): MoveHistoryObserverSnapshot {
  const wrapper = root.querySelector(SELECTORS.MOVE_HISTORY_WRAPPER);
  if (wrapper === null) {
    return snapshot("history-hydrating", timestamp, {
      completeFromStart: false,
      reason: "history-hydrating",
    });
  }

  const list = wrapper.querySelector(SELECTORS.MOVE_HISTORY_LIST);
  if (list === null) {
    return snapshot("history-hydrating", timestamp, {
      completeFromStart: false,
      reason: "history-hydrating",
    });
  }

  const rows = Array.from(list.querySelectorAll(SELECTORS.MOVE_HISTORY_ROWS));
  if (rows.length === 0) {
    return snapshot("history-empty", timestamp, {
      completeFromStart: true,
      reason: "no-moves-observed",
    });
  }

  const plies: MoveHistoryPly[] = [];
  let expectedMoveNumber = 1;
  let expectedZeroBasedPlyIndex = 0;

  for (const row of rows) {
    const moveNumberText = row.getAttribute("data-whole-move-number");
    const moveNumber = moveNumberText === null
      ? Number.NaN
      : Number.parseInt(moveNumberText, 10);
    if (moveNumber !== expectedMoveNumber) {
      return snapshot(
        expectedMoveNumber === 1 ? "history-partial" : "history-malformed",
        timestamp,
        {
          completeFromStart: false,
          reason: expectedMoveNumber === 1 ? "history-start-missing" : "history-gap",
          plies,
        },
      );
    }

    const whiteNode = row.querySelector(SELECTORS.MOVE_HISTORY_WHITE_NODE);
    const blackNode = row.querySelector(SELECTORS.MOVE_HISTORY_BLACK_NODE);
    if (whiteNode === null && blackNode === null) {
      return snapshot("history-malformed", timestamp, {
        completeFromStart: false,
        reason: "history-malformed",
        plies,
      });
    }

    if (whiteNode === null) {
      return snapshot(
        expectedZeroBasedPlyIndex === 0 ? "history-partial" : "history-malformed",
        timestamp,
        {
          completeFromStart: false,
          reason: expectedZeroBasedPlyIndex === 0 ? "history-start-missing" : "history-gap",
          plies,
        },
      );
    }

    const whitePly = createPly(
      whiteNode,
      expectedZeroBasedPlyIndex,
      expectedMoveNumber,
      "white",
    );
    if (whitePly.kind !== "ok") {
      return snapshot(
        whitePly.kind === "start-missing" ? "history-partial" : "history-malformed",
        timestamp,
        {
          completeFromStart: false,
          reason: whitePly.kind === "start-missing" ? "history-start-missing" : "history-malformed",
          plies,
        },
      );
    }
    plies.push(whitePly.ply);
    expectedZeroBasedPlyIndex++;

    if (blackNode !== null) {
      const blackPly = createPly(
        blackNode,
        expectedZeroBasedPlyIndex,
        expectedMoveNumber,
        "black",
      );
      if (blackPly.kind !== "ok") {
        return snapshot(
          blackPly.kind === "start-missing" ? "history-partial" : "history-malformed",
          timestamp,
          {
            completeFromStart: false,
            reason: blackPly.kind === "start-missing" ? "history-start-missing" : "history-gap",
            plies,
          },
        );
      }
      plies.push(blackPly.ply);
      expectedZeroBasedPlyIndex++;
    }

    expectedMoveNumber++;
  }

  return snapshot("history-ready", timestamp, {
    completeFromStart: true,
    reason: null,
    plies,
  });
}
