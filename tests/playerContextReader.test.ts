import assert from "node:assert/strict";
import test from "node:test";

import {
  readAuthenticatedIdentity,
  readPlayerContext,
} from "../src/chesscom/playerContextReader.js";
import { CLASS_NAMES, SELECTORS } from "../src/chesscom/selectors.js";
import { fakeElement, fakeRoot } from "./domFakes.js";

type Position = "top" | "bottom";
type Color = "white" | "black";
type VisualUsernameVariant = Color | "ambiguous" | null;

const VISUAL_USERNAME_WHITE_CLASS = "cc-user-username-white";
const VISUAL_USERNAME_BLACK_CLASS = "cc-user-username-black";

function memberLink(href: string | null, textContent: string | null): Element {
  return fakeElement({
    textContent,
    attributes: href === null ? {} : { href },
  });
}

function usernameElement(username: string, visualVariant: VisualUsernameVariant): Element {
  const classes = visualVariant === "white"
    ? [VISUAL_USERNAME_WHITE_CLASS]
    : visualVariant === "black"
      ? [VISUAL_USERNAME_BLACK_CLASS]
      : visualVariant === "ambiguous"
        ? [VISUAL_USERNAME_WHITE_CLASS, VISUAL_USERNAME_BLACK_CLASS]
        : [];
  return fakeElement({ classes, textContent: username });
}

function player(
  username: string | null,
  visualVariant: VisualUsernameVariant,
  rating: string | null = null,
): Element {
  return fakeElement({
    query: {
      [SELECTORS.PLAYER_USERNAME]: username === null
        ? null
        : usernameElement(username, visualVariant),
      [SELECTORS.PLAYER_RATING]: rating === null
        ? null
        : fakeElement({ textContent: rating }),
    },
  });
}

function clock(position: Position, color: Color | "ambiguous" | null): Element {
  const classes = [
    "clock-component",
    position === "top" ? CLASS_NAMES.CLOCK_TOP : CLASS_NAMES.CLOCK_BOTTOM,
  ];
  if (color === "white" || color === "ambiguous") classes.push(CLASS_NAMES.CLOCK_WHITE);
  if (color === "black" || color === "ambiguous") classes.push(CLASS_NAMES.CLOCK_BLACK);
  return fakeElement({ classes });
}

interface RootFixture {
  readonly authenticated?: readonly Element[];
  readonly topUsername?: string | null;
  readonly bottomUsername?: string | null;
  readonly topUsernameVisualVariant?: VisualUsernameVariant;
  readonly bottomUsernameVisualVariant?: VisualUsernameVariant;
  readonly topClockColor?: Color | "ambiguous" | null;
  readonly bottomClockColor?: Color | "ambiguous" | null;
  readonly topRating?: string | null;
  readonly bottomRating?: string | null;
  readonly clocks?: readonly Element[];
}

function contextRoot(fixture: RootFixture): ParentNode {
  const top = player(
    fixture.topUsername ?? null,
    fixture.topUsernameVisualVariant ?? null,
    fixture.topRating ?? null,
  );
  const bottom = player(
    fixture.bottomUsername ?? null,
    fixture.bottomUsernameVisualVariant ?? null,
    fixture.bottomRating ?? null,
  );
  const clocks: Element[] = fixture.clocks === undefined ? [] : [...fixture.clocks];
  if (fixture.clocks === undefined) {
    if (fixture.topClockColor !== undefined) {
      clocks.push(clock("top", fixture.topClockColor));
    }
    if (fixture.bottomClockColor !== undefined) {
      clocks.push(clock("bottom", fixture.bottomClockColor));
    }
  }
  return fakeRoot({
    query: {
      [SELECTORS.PLAYER_TOP]: top,
      [SELECTORS.PLAYER_BOTTOM]: bottom,
    },
    queryAll: {
      [SELECTORS.AUTHENTICATED_MEMBER_LINK]: fixture.authenticated ?? [],
      [SELECTORS.CLOCK]: clocks,
    },
  });
}

test("extracts the authenticated username from an absolute Chess.com member URL", () => {
  const root = contextRoot({
    authenticated: [memberLink("https://www.chess.com/member/dalkoniow", "Dalkoniow")],
  });

  assert.deepEqual(readAuthenticatedIdentity(root), {
    kind: "available",
    username: "Dalkoniow",
    source: "sidebar-member-link",
  });
});

test("extracts the authenticated username from a relative member URL", () => {
  const root = contextRoot({
    authenticated: [memberLink("/member/Dalkoniow/", "Dalkoniow")],
  });

  assert.deepEqual(readAuthenticatedIdentity(root), {
    kind: "available",
    username: "Dalkoniow",
    source: "sidebar-member-link",
  });
});

test("identifies the bottom player by username without deriving identity from position", () => {
  const root = contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    topUsernameVisualVariant: "black",
    bottomUsernameVisualVariant: "white",
    topRating: "(402)",
    bottomRating: "(615)",
  });

  assert.deepEqual(readPlayerContext(root, 10), {
    authenticated: {
      kind: "available",
      username: "Dalkoniow",
      source: "sidebar-member-link",
    },
    local: {
      username: "Dalkoniow",
      position: "bottom",
      color: "white",
      rating: 615,
    },
    opponent: {
      username: "varaa2",
      position: "top",
      color: "black",
      rating: 402,
    },
    unavailableReason: null,
    mismatches: [],
    timestamp: 10,
  });
});

test("identifies the top player with a case-insensitive comparison", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/DALKONIOW", "DALKONIOW")],
    topUsername: "Dalkoniow",
    bottomUsername: "varaa2",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 11);

  assert.deepEqual(context.local, {
    username: "Dalkoniow",
    position: "top",
    color: "black",
    rating: null,
  });
  assert.deepEqual(context.opponent, {
    username: "varaa2",
    position: "bottom",
    color: "white",
    rating: null,
  });
});

test("accepts duplicate sidebar candidates only when they identify the same account", () => {
  const identical = contextRoot({
    authenticated: [
      memberLink("/member/dalkoniow", "Dalkoniow"),
      memberLink("https://www.chess.com/member/DALKONIOW", "DALKONIOW"),
    ],
  });
  const conflicting = contextRoot({
    authenticated: [
      memberLink("/member/dalkoniow", "Dalkoniow"),
      memberLink("/member/varaa2", "varaa2"),
    ],
  });

  assert.equal(readAuthenticatedIdentity(identical).kind, "available");
  assert.deepEqual(readAuthenticatedIdentity(conflicting), {
    kind: "unavailable",
    reason: "authenticated-member-links-conflict",
  });
});

test("keeps authenticated identity unavailable when the sidebar signal is absent or invalid", () => {
  assert.deepEqual(readAuthenticatedIdentity(contextRoot({})), {
    kind: "unavailable",
    reason: "authenticated-member-link-not-found",
  });
  assert.deepEqual(readAuthenticatedIdentity(contextRoot({
    authenticated: [memberLink("https://example.com/member/dalkoniow", "Dalkoniow")],
  })), {
    kind: "unavailable",
    reason: "authenticated-member-link-invalid",
  });
});

test("rejects malformed or non-username member paths conservatively", () => {
  const invalidHrefs = [
    "/member/dalkoniow/extra",
    "/member/%2Fdalkoniow",
    "/member/%5Cdalkoniow",
    "/member/%20dalkoniow%20",
    "/member/%E0%A4%A",
  ];

  for (const href of invalidHrefs) {
    assert.deepEqual(readAuthenticatedIdentity(contextRoot({
      authenticated: [memberLink(href, "Dalkoniow")],
    })), {
      kind: "unavailable",
      reason: "authenticated-member-link-invalid",
    }, href);
  }
});

test("one invalid sidebar candidate invalidates an otherwise matching candidate set", () => {
  const identity = readAuthenticatedIdentity(contextRoot({
    authenticated: [
      memberLink("/member/dalkoniow", "Dalkoniow"),
      memberLink("/member/dalkoniow/extra", "Dalkoniow"),
    ],
  }));

  assert.deepEqual(identity, {
    kind: "unavailable",
    reason: "authenticated-member-link-invalid",
  });
});

test("returns local player unavailable when authenticated username matches neither player", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "someone-else",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 12);

  assert.equal(context.unavailableReason, "authenticated-player-not-found");
  assert.deepEqual(context.local, {
    username: null,
    position: null,
    color: null,
    rating: null,
  });
  assert.deepEqual(context.opponent, context.local);
});

test("returns unavailable when authenticated username matches both player blocks", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "DALKONIOW",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 13);

  assert.equal(context.unavailableReason, "authenticated-player-ambiguous");
  assert.equal(context.local.position, null);
  assert.equal(context.opponent.position, null);
});

test("never falls back to bottom as local when authenticated identity is absent", () => {
  const context = readPlayerContext(contextRoot({
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 14);

  assert.equal(context.authenticated.kind, "unavailable");
  assert.equal(context.unavailableReason, "authenticated-member-link-not-found");
  assert.equal(context.local.position, null);
  assert.equal(context.local.username, null);
});

test("Flip Board only changes the matched position, not local identity or color", () => {
  const authenticated = [memberLink("/member/dalkoniow", "Dalkoniow")];
  const localAtBottom = readPlayerContext(contextRoot({
    authenticated,
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 15);
  const localAtTop = readPlayerContext(contextRoot({
    authenticated,
    topUsername: "Dalkoniow",
    bottomUsername: "varaa2",
    topClockColor: "white",
    bottomClockColor: "black",
  }), 16);

  assert.equal(localAtBottom.local.username, "Dalkoniow");
  assert.equal(localAtBottom.local.position, "bottom");
  assert.equal(localAtTop.local.username, "Dalkoniow");
  assert.equal(localAtTop.local.position, "top");
  assert.equal(localAtTop.local.color, "white");
});

test("White Always on Bottom cannot turn a bottom player into the local player", () => {
  const authenticated = [memberLink("/member/dalkoniow", "Dalkoniow")];
  const localBlackAtTop = readPlayerContext(contextRoot({
    authenticated,
    topUsername: "Dalkoniow",
    bottomUsername: "varaa2",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 16);
  const localBlackAtBottom = readPlayerContext(contextRoot({
    authenticated,
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "white",
    bottomClockColor: "black",
  }), 17);

  assert.equal(localBlackAtTop.local.username, "Dalkoniow");
  assert.equal(localBlackAtTop.local.position, "top");
  assert.equal(localBlackAtTop.local.color, "black");
  assert.equal(localBlackAtBottom.local.username, "Dalkoniow");
  assert.equal(localBlackAtBottom.local.position, "bottom");
  assert.equal(localBlackAtBottom.local.color, "black");
});

test("uses only positional clock classes as player color signals", () => {
  const visualOnly = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topUsernameVisualVariant: "white",
    bottomUsernameVisualVariant: "black",
  }), 17);
  const clockOnly = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 18);

  assert.equal(visualOnly.local.color, null);
  assert.equal(visualOnly.opponent.color, null);
  assert.deepEqual(visualOnly.mismatches, []);
  assert.equal(clockOnly.local.color, "white");
  assert.equal(clockOnly.opponent.color, "black");
});

test("ignores cc-user-username-white when the positional clock is black", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "white",
    bottomClockColor: "black",
    bottomUsernameVisualVariant: "white",
  }), 18);

  assert.equal(context.local.color, "black");
  assert.equal(context.opponent.color, "white");
  assert.deepEqual(context.mismatches, []);
});

test("ignores cc-user-username-black when the positional clock is white", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    bottomUsernameVisualVariant: "black",
  }), 19);

  assert.equal(context.local.color, "white");
  assert.equal(context.opponent.color, "black");
  assert.deepEqual(context.mismatches, []);
});

test("never falls back to a visual username class when clock color is absent", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "white",
    bottomUsernameVisualVariant: "black",
  }), 20);

  assert.equal(context.local.color, null);
  assert.equal(context.opponent.color, "white");
  assert.deepEqual(context.mismatches, []);
});

test("derives opponent color from a reliable local color when opponent color signal is absent", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    bottomClockColor: "white",
  }), 18);

  assert.equal(context.local.color, "white");
  assert.equal(context.opponent.color, "black");
  assert.deepEqual(context.mismatches, []);
});

test("visual username variants never contradict positional clock color", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    topUsernameVisualVariant: "black",
    bottomUsernameVisualVariant: "black",
  }), 19);

  assert.equal(context.local.color, "white");
  assert.equal(context.opponent.color, "black");
  assert.deepEqual(context.mismatches, []);
});

test("ambiguous color classes and equal position colors never invent a color", () => {
  const ambiguous = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "ambiguous",
  }), 20);
  const equal = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "white",
    bottomClockColor: "white",
  }), 21);

  assert.equal(ambiguous.local.color, null);
  assert.ok(ambiguous.mismatches.some((entry) => entry.kind === "ambiguous-clock-color"));
  assert.equal(equal.local.color, null);
  assert.equal(equal.opponent.color, null);
  assert.ok(equal.mismatches.some((entry) => entry.kind === "position-color-conflict"));
});

test("visual username variants are ignored and conflicting positional clocks stay unavailable", () => {
  const visuallyAmbiguous = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    topUsernameVisualVariant: "white",
    bottomUsernameVisualVariant: "ambiguous",
  }), 22);
  const clockConflict = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    clocks: [clock("top", "black"), clock("bottom", "white"), clock("bottom", "black")],
  }), 23);

  assert.equal(visuallyAmbiguous.local.color, "white");
  assert.equal(visuallyAmbiguous.opponent.color, "black");
  assert.deepEqual(visuallyAmbiguous.mismatches, []);
  assert.equal(clockConflict.local.color, null);
  assert.ok(clockConflict.mismatches.some(
    (entry) => entry.kind === "positional-clock-conflict",
  ));
});

test("an ambiguous local clock cannot be masked by a visual username variant", () => {
  const ambiguousClockWithUsername = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    bottomClockColor: "ambiguous",
    bottomUsernameVisualVariant: "white",
  }), 24);
  const ambiguousVisualVariantWithClock = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    bottomUsernameVisualVariant: "ambiguous",
  }), 25);

  assert.equal(ambiguousClockWithUsername.local.color, null);
  assert.equal(ambiguousClockWithUsername.opponent.color, null);
  assert.ok(ambiguousClockWithUsername.mismatches.some(
    (entry) => entry.kind === "ambiguous-clock-color" && entry.position === "bottom",
  ));
  assert.equal(ambiguousVisualVariantWithClock.local.color, "white");
  assert.equal(ambiguousVisualVariantWithClock.opponent.color, "black");
  assert.deepEqual(ambiguousVisualVariantWithClock.mismatches, []);
});

test("a later read on the same root resolves player-block hydration without cached fallback", () => {
  const authenticated = memberLink("/member/dalkoniow", "Dalkoniow");
  let bottomUsername: string | null = null;
  const root = {
    querySelector(selector: string): Element | null {
      if (selector === SELECTORS.PLAYER_TOP) return player("varaa2", "black");
      if (selector === SELECTORS.PLAYER_BOTTOM) return player(bottomUsername, "white");
      return null;
    },
    querySelectorAll(selector: string): NodeListOf<Element> {
      const elements = selector === SELECTORS.AUTHENTICATED_MEMBER_LINK
        ? [authenticated]
        : selector === SELECTORS.CLOCK
          ? [clock("top", "black"), clock("bottom", "white")]
          : [];
      return elements as unknown as NodeListOf<Element>;
    },
  } as unknown as ParentNode;

  const beforeHydration = readPlayerContext(root, 24);
  bottomUsername = "Dalkoniow";
  const afterHydration = readPlayerContext(root, 25);

  assert.equal(beforeHydration.unavailableReason, "authenticated-player-not-found");
  assert.equal(beforeHydration.local.position, null);
  assert.equal(afterHydration.unavailableReason, null);
  assert.equal(afterHydration.local.username, "Dalkoniow");
  assert.equal(afterHydration.local.position, "bottom");
});

test("a uniquely matched local player remains valid when opponent username is absent", () => {
  const context = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: null,
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
  }), 26);

  assert.equal(context.unavailableReason, null);
  assert.equal(context.local.username, "Dalkoniow");
  assert.equal(context.opponent.username, null);
  assert.equal(context.opponent.position, "top");
});

test("rating is nullable, strict, and refreshed with the current DOM", () => {
  const valid = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    bottomRating: " (615) ",
  }), 22);
  const malformed = readPlayerContext(contextRoot({
    authenticated: [memberLink("/member/dalkoniow", "Dalkoniow")],
    topUsername: "varaa2",
    bottomUsername: "Dalkoniow",
    topClockColor: "black",
    bottomClockColor: "white",
    bottomRating: "615 rapid",
  }), 23);

  assert.equal(valid.local.rating, 615);
  assert.equal(malformed.local.rating, null);
  assert.equal(malformed.timestamp, 23);
});
