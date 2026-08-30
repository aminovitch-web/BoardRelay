export interface FakeElementOptions {
  readonly classes?: readonly string[];
  readonly textContent?: string | null;
  readonly childNodes?: readonly Node[];
  readonly attributes?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, Element | null>>;
  readonly queryAll?: Readonly<Record<string, readonly Element[]>>;
}

function asNodeList(elements: readonly Element[]): NodeListOf<Element> {
  return elements as unknown as NodeListOf<Element>;
}

function asChildNodeList(nodes: readonly Node[]): NodeListOf<ChildNode> {
  return nodes as unknown as NodeListOf<ChildNode>;
}

function classList(tokens: readonly string[]): DOMTokenList {
  const values = [...tokens];
  return {
    contains(token: string): boolean {
      return values.includes(token);
    },
    [Symbol.iterator](): ArrayIterator<string> {
      return values[Symbol.iterator]();
    },
  } as unknown as DOMTokenList;
}

export function fakeElement(options: FakeElementOptions = {}): Element {
  const queries = options.query ?? {};
  const queryLists = options.queryAll ?? {};
  const attributes = options.attributes ?? {};
  const childNodes = options.childNodes ?? [];
  const textContent = options.textContent
    ?? childNodes.map((node) => node.textContent ?? "").join("");

  return {
    nodeType: 1,
    classList: classList(options.classes ?? []),
    textContent,
    childNodes: asChildNodeList(childNodes),
    querySelector(selector: string): Element | null {
      return queries[selector] ?? null;
    },
    querySelectorAll(selector: string): NodeListOf<Element> {
      return asNodeList(queryLists[selector] ?? []);
    },
    getAttribute(name: string): string | null {
      return attributes[name] ?? null;
    },
  } as unknown as Element;
}

export function fakeTextNode(textContent: string): Node {
  return {
    nodeType: 3,
    textContent,
    nodeValue: textContent,
    childNodes: asChildNodeList([]),
  } as unknown as Node;
}

export function fakeRoot(options: {
  readonly query?: Readonly<Record<string, Element | null>>;
  readonly queryAll?: Readonly<Record<string, readonly Element[]>>;
}): ParentNode {
  const queries = options.query ?? {};
  const queryLists = options.queryAll ?? {};

  return {
    querySelector(selector: string): Element | null {
      return queries[selector] ?? null;
    },
    querySelectorAll(selector: string): NodeListOf<Element> {
      return asNodeList(queryLists[selector] ?? []);
    },
  } as unknown as ParentNode;
}
