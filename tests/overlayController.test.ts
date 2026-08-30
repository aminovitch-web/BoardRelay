import assert from "node:assert/strict";
import test from "node:test";

import {
  createBoardRelayOverlayController,
  type BoardRelayOverlayController,
} from "../src/overlay/overlayController.js";
import type { BoardRelayOverlayViewModel } from "../src/overlay/overlayTypes.js";

class FakeNodeList<T> extends Array<T> {
  item(index: number): T | null {
    return this[index] ?? null;
  }
}

type EventHandler = () => void;

class FakeTextNode {
  readonly nodeType = 3;

  constructor(public textContent: string) {}
}

class FakeElement {
  readonly nodeType = 1;
  readonly childNodes = new FakeNodeList<FakeElement | FakeTextNode>();
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly listeners = new Map<string, EventHandler[]>();
  parentNode: FakeElement | null = null;
  hidden = false;
  value = "";
  private text = "";

  constructor(
    readonly ownerDocument: FakeDocument,
    readonly tagName: string,
  ) {}

  append(...nodes: (FakeElement | FakeTextNode)[]): void {
    for (const node of nodes) {
      if (node instanceof FakeElement) node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  appendChild(node: FakeElement | FakeTextNode): FakeElement | FakeTextNode {
    this.append(node);
    return node;
  }

  remove(): void {
    if (this.parentNode === null) return;
    const index = this.parentNode.childNodes.indexOf(this);
    if (index >= 0) this.parentNode.childNodes.splice(index, 1);
    this.parentNode = null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name.startsWith("data-")) {
      this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = value;
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name.startsWith("data-")) {
      delete this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())];
    }
  }

  addEventListener(type: string, handler: EventHandler): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(handler);
    this.listeners.set(type, existing);
  }

  dispatch(type: string): void {
    for (const handler of this.listeners.get(type) ?? []) handler();
  }

  click(): void {
    this.dispatch("click");
  }

  change(): void {
    this.dispatch("change");
  }

  set textContent(value: string | null) {
    this.text = value ?? "";
    this.childNodes.length = 0;
  }

  get textContent(): string {
    if (this.childNodes.length === 0) return this.text;
    return this.childNodes.map((node) => node.textContent).join("");
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeNodeList<FakeElement> {
    const matches = new FakeNodeList<FakeElement>();
    const visit = (node: FakeElement | FakeTextNode): void => {
      if (!(node instanceof FakeElement)) return;
      if (matchesSelector(node, selector)) matches.push(node);
      for (const child of node.childNodes) visit(child);
    };
    for (const child of this.childNodes) visit(child);
    return matches;
  }
}

class FakeDocument {
  readonly nodeType = 9;
  readonly body = new FakeElement(this, "body");
  readonly documentElement = new FakeElement(this, "html");

  constructor() {
    this.documentElement.append(this.body);
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(this, tagName.toLowerCase());
  }

  createTextNode(text: string): FakeTextNode {
    return new FakeTextNode(text);
  }

  querySelector(selector: string): FakeElement | null {
    if (selector === "body") return this.body;
    if (selector === "html") return this.documentElement;
    return this.documentElement.querySelector(selector);
  }
}

function matchesSelector(element: FakeElement, selector: string): boolean {
  const dataField = /^\[data-boardrelay-field="([^"]+)"\]$/.exec(selector)?.[1];
  if (dataField !== undefined) {
    return element.getAttribute("data-boardrelay-field") === dataField;
  }
  const dataRoot = /^\[data-boardrelay-overlay="([^"]+)"\]$/.exec(selector)?.[1];
  if (dataRoot !== undefined) {
    return element.getAttribute("data-boardrelay-overlay") === dataRoot;
  }
  if (selector === "button") return element.tagName === "button";
  if (selector === "select") return element.tagName === "select";
  if (selector === "pre") return element.tagName === "pre";
  return false;
}

function baseViewModel(): BoardRelayOverlayViewModel {
  return {
    connection: "WAITING",
    mode: "HUMAN_LIVE",
    game: { detected: false, gameId: null },
    localColor: null,
    turn: null,
    clocks: { localTime: null, opponentTime: null },
    chess: {
      status: "idle",
      historyLength: null,
      fen: null,
    },
    reconstruction: "unavailable",
    engine: {
      status: "blocked",
      modeBlocked: true,
      analysisStatus: null,
      analysisId: null,
      positionId: null,
      depth: null,
      scoreCp: null,
      scoreMate: null,
      bestmove: null,
      pv: [],
      blockedReason: "HUMAN_LIVE",
    },
  };
}

function readField(
  document: FakeDocument,
  field: string,
): string {
  const element = document.querySelector(`[data-boardrelay-field="${field}"]`);
  assert.ok(element, `Missing field ${field}`);
  if (element.tagName === "select") return element.value;
  return element.textContent;
}

test("creates a compact overlay and renders the base status fields", () => {
  const document = new FakeDocument();
  const controller = createBoardRelayOverlayController(document as unknown as Document);

  controller.update(baseViewModel());

  const overlay = document.querySelector('[data-boardrelay-overlay="root"]');
  const modeSelect = document.querySelector('[data-boardrelay-field="mode"]');
  assert.ok(overlay);
  assert.ok(modeSelect);
  assert.match(overlay.textContent, /BoardRelay/);
  assert.match(readField(document, "connection"), /WAITING/);
  assert.equal(readField(document, "mode"), "HUMAN_LIVE");
  assert.match(readField(document, "game"), /unavailable/);
  assert.match(readField(document, "chess-state"), /idle/);
  assert.match(readField(document, "reconstruction"), /unavailable/);
});

test("mode selector emits requested known modes and keeps the effective mode in sync", () => {
  const document = new FakeDocument();
  const requested: string[] = [];
  const controller = createBoardRelayOverlayController(
    document as unknown as Document,
    undefined,
    {
      onModeChange(mode) {
        requested.push(mode);
        return mode;
      },
    },
  );

  controller.update(baseViewModel());
  const select = document.querySelector('[data-boardrelay-field="mode"]');
  assert.ok(select);
  assert.equal(select.value, "HUMAN_LIVE");

  select.value = "BOT";
  select.change();
  select.value = "ANALYSIS";
  select.change();
  select.value = "TRAINING";
  select.change();

  assert.deepEqual(requested, ["BOT", "ANALYSIS", "TRAINING"]);
  assert.equal(select.value, "TRAINING");
});

test("updates tracking fields including clocks, history length, and truncated FEN", () => {
  const document = new FakeDocument();
  const controller = createBoardRelayOverlayController(document as unknown as Document);
  const view = baseViewModel();
  view.connection = "CONNECTED";
  view.mode = "ANALYSIS";
  view.game = { detected: true, gameId: "173460826098" };
  view.localColor = "black";
  view.turn = "white";
  view.clocks = { localTime: "08:59", opponentTime: "09:58" };
  view.chess = {
    status: "tracking",
    historyLength: 12,
    fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
  };
  view.reconstruction = "idle";

  controller.update(view);

  assert.match(readField(document, "connection"), /CONNECTED/);
  assert.match(readField(document, "game"), /173460826098/);
  assert.match(readField(document, "local-color"), /black/);
  assert.match(readField(document, "turn"), /white/);
  assert.match(readField(document, "clock"), /08:59/);
  assert.match(readField(document, "clock"), /09:58/);
  assert.match(readField(document, "history"), /12/);
  const fen = document.querySelector('[data-boardrelay-field="fen"]');
  assert.ok(fen);
  assert.match(fen.textContent, /r1bqkbnr/);
  assert.equal(
    fen.getAttribute("title"),
    "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
  );
});

test("renders reconstruction-required and engine analyzing details in authorized modes", () => {
  const document = new FakeDocument();
  const controller = createBoardRelayOverlayController(document as unknown as Document);
  const view = baseViewModel();
  view.mode = "TRAINING";
  view.connection = "CONNECTED";
  view.reconstruction = "waiting-history";
  view.chess = {
    status: "reconstruction-required",
    historyLength: 8,
    fen: null,
  };
  view.engine = {
    status: "analyzing",
    modeBlocked: false,
    analysisStatus: "partial",
    analysisId: "analysis-7",
    positionId: "position-9",
    depth: 14,
    scoreCp: 32,
    scoreMate: null,
    bestmove: "e2e4",
    pv: ["e2e4", "e7e5", "g1f3"],
    blockedReason: null,
  };

  controller.update(view);

  assert.match(readField(document, "reconstruction"), /waiting-history/);
  assert.match(readField(document, "engine-status"), /ANALYZING/);
  assert.match(readField(document, "engine-analysis-id"), /analysis-7/);
  assert.match(readField(document, "engine-position-id"), /position-9/);
  assert.match(readField(document, "engine-depth"), /14/);
  assert.match(readField(document, "engine-score"), /32/);
  assert.match(readField(document, "engine-bestmove"), /e2e4/);
  assert.match(readField(document, "engine-pv"), /e2e4 e7e5 g1f3/);
});

test("HUMAN_LIVE keeps live engine fields visible when the mode is authorized", () => {
  const document = new FakeDocument();
  const controller = createBoardRelayOverlayController(document as unknown as Document);
  const view = baseViewModel();
  view.engine = {
    status: "analyzing",
    modeBlocked: false,
    analysisStatus: "completed",
    analysisId: "analysis-99",
    positionId: "position-99",
    depth: 18,
    scoreCp: 85,
    scoreMate: null,
    bestmove: "g1f3",
    pv: ["g1f3", "d7d5"],
    blockedReason: "HUMAN_LIVE",
  };

  controller.update(view);

  assert.match(readField(document, "engine-status"), /ANALYZING/);
  assert.match(readField(document, "engine-bestmove"), /g1f3/);
  assert.match(readField(document, "engine-pv"), /g1f3 d7d5/);
  assert.match(readField(document, "engine-score"), /85/);
});

test("toggle button collapses and re-expands overlay details", () => {
  const document = new FakeDocument();
  const controller = createBoardRelayOverlayController(document as unknown as Document);

  controller.update(baseViewModel());

  const details = document.querySelector('[data-boardrelay-overlay="details"]');
  const button = document.querySelector("button");
  assert.ok(details);
  assert.ok(button);
  assert.equal(details.hidden, false);

  button.click();
  assert.equal(details.hidden, true);

  button.click();
  assert.equal(details.hidden, false);
});

test("dispose removes the overlay from the page", () => {
  const document = new FakeDocument();
  const controller: BoardRelayOverlayController = createBoardRelayOverlayController(
    document as unknown as Document,
  );

  controller.update(baseViewModel());
  assert.ok(document.querySelector('[data-boardrelay-overlay="root"]'));

  controller.dispose();

  assert.equal(document.querySelector('[data-boardrelay-overlay="root"]'), null);
});
