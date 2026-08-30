import { SELECTORS } from "../src/chesscom/selectors.js";
import { fakeElement, fakeRoot, fakeTextNode } from "./domFakes.js";

export const REAL_MOVE_HISTORY_SAN = [
  "d4",
  "d5",
  "e4",
  "dxe4",
  "b4",
  "e5",
  "Nc3",
  "exd4",
] as const;

type MoveHistoryToken = string | { readonly figurine: string };

function figurineNode(figurine: string): Element {
  return fakeElement({
    attributes: { "data-figurine": figurine },
  });
}

function sanContent(tokens: readonly MoveHistoryToken[]): Element {
  return fakeElement({
    childNodes: tokens.map((token) => (
      typeof token === "string"
        ? fakeTextNode(token)
        : figurineNode(token.figurine)
    )),
  });
}

function moveNode(
  _color: "white" | "black",
  dataNode: string,
  tokens: readonly MoveHistoryToken[],
): Element {
  const content = sanContent(tokens);
  return fakeElement({
    attributes: { "data-node": dataNode },
    query: {
      [SELECTORS.MOVE_HISTORY_CONTENT]: content,
    },
  });
}

function moveRow(options: {
  readonly moveNumber: number;
  readonly white: { readonly dataNode: string; readonly tokens: readonly MoveHistoryToken[] } | null;
  readonly black?: { readonly dataNode: string; readonly tokens: readonly MoveHistoryToken[] } | null;
}): Element {
  return fakeElement({
    attributes: { "data-whole-move-number": String(options.moveNumber) },
    query: {
      [SELECTORS.MOVE_HISTORY_WHITE_NODE]: options.white === null
        ? null
        : moveNode("white", options.white.dataNode, options.white.tokens),
      [SELECTORS.MOVE_HISTORY_BLACK_NODE]: options.black === undefined || options.black === null
        ? null
        : moveNode("black", options.black.dataNode, options.black.tokens),
    },
  });
}

export function realMoveHistoryRoot(): ParentNode {
  const rows = [
    moveRow({
      moveNumber: 1,
      white: { dataNode: "0-0", tokens: ["d4 "] },
      black: { dataNode: "0-1", tokens: ["d5 "] },
    }),
    moveRow({
      moveNumber: 2,
      white: { dataNode: "0-2", tokens: ["e4 "] },
      black: { dataNode: "0-3", tokens: ["dxe4 "] },
    }),
    moveRow({
      moveNumber: 3,
      white: { dataNode: "0-4", tokens: ["b4 "] },
      black: { dataNode: "0-5", tokens: ["e5 "] },
    }),
    moveRow({
      moveNumber: 4,
      white: { dataNode: "0-6", tokens: [{ figurine: "N" }, " c3 "] },
      black: { dataNode: "0-7", tokens: ["exd4 "] },
    }),
  ] as const;
  const list = fakeElement({
    queryAll: { [SELECTORS.MOVE_HISTORY_ROWS]: rows },
  });
  const wrapper = fakeElement({
    query: { [SELECTORS.MOVE_HISTORY_LIST]: list },
  });
  return fakeRoot({
    query: { [SELECTORS.MOVE_HISTORY_WRAPPER]: wrapper },
  });
}

export function whiteOnlyMoveHistoryRoot(): ParentNode {
  const row = moveRow({
    moveNumber: 1,
    white: { dataNode: "0-0", tokens: ["d4 "] },
  });
  const list = fakeElement({
    queryAll: { [SELECTORS.MOVE_HISTORY_ROWS]: [row] },
  });
  const wrapper = fakeElement({
    query: { [SELECTORS.MOVE_HISTORY_LIST]: list },
  });
  return fakeRoot({
    query: { [SELECTORS.MOVE_HISTORY_WRAPPER]: wrapper },
  });
}

export function malformedContentMoveHistoryRoot(): ParentNode {
  const row = moveRow({
    moveNumber: 1,
    white: {
      dataNode: "0-0",
      tokens: [],
    },
  });
  const malformedContent = fakeElement({
    childNodes: [fakeElement({ childNodes: [fakeTextNode("c3")] })],
  });
  const malformedNode = fakeElement({
    attributes: { "data-node": "0-0" },
    query: { [SELECTORS.MOVE_HISTORY_WHITE_CONTENT]: malformedContent },
  });
  const malformedRow = fakeElement({
    attributes: { "data-whole-move-number": "1" },
    query: {
      [SELECTORS.MOVE_HISTORY_WHITE_NODE]: malformedNode,
      [SELECTORS.MOVE_HISTORY_BLACK_NODE]: null,
    },
  });
  const list = fakeElement({
    queryAll: { [SELECTORS.MOVE_HISTORY_ROWS]: [malformedRow, row] },
  });
  const wrapper = fakeElement({
    query: { [SELECTORS.MOVE_HISTORY_LIST]: list },
  });
  return fakeRoot({
    query: { [SELECTORS.MOVE_HISTORY_WRAPPER]: wrapper },
  });
}

export function discontinuousDataNodeRoot(): ParentNode {
  const row = moveRow({
    moveNumber: 1,
    white: { dataNode: "0-0", tokens: ["d4 "] },
    black: { dataNode: "0-2", tokens: ["d5 "] },
  });
  const list = fakeElement({
    queryAll: { [SELECTORS.MOVE_HISTORY_ROWS]: [row] },
  });
  const wrapper = fakeElement({
    query: { [SELECTORS.MOVE_HISTORY_LIST]: list },
  });
  return fakeRoot({
    query: { [SELECTORS.MOVE_HISTORY_WRAPPER]: wrapper },
  });
}

export function discontinuousMoveNumberRoot(): ParentNode {
  const rows = [
    moveRow({
      moveNumber: 1,
      white: { dataNode: "0-0", tokens: ["d4 "] },
      black: { dataNode: "0-1", tokens: ["d5 "] },
    }),
    moveRow({
      moveNumber: 3,
      white: { dataNode: "0-2", tokens: ["e4 "] },
      black: { dataNode: "0-3", tokens: ["dxe4 "] },
    }),
  ];
  const list = fakeElement({
    queryAll: { [SELECTORS.MOVE_HISTORY_ROWS]: rows },
  });
  const wrapper = fakeElement({
    query: { [SELECTORS.MOVE_HISTORY_LIST]: list },
  });
  return fakeRoot({
    query: { [SELECTORS.MOVE_HISTORY_WRAPPER]: wrapper },
  });
}

export function missingFirstPlyRoot(): ParentNode {
  const row = moveRow({
    moveNumber: 1,
    white: { dataNode: "0-1", tokens: ["d4 "] },
  });
  const list = fakeElement({
    queryAll: { [SELECTORS.MOVE_HISTORY_ROWS]: [row] },
  });
  const wrapper = fakeElement({
    query: { [SELECTORS.MOVE_HISTORY_LIST]: list },
  });
  return fakeRoot({
    query: { [SELECTORS.MOVE_HISTORY_WRAPPER]: wrapper },
  });
}
