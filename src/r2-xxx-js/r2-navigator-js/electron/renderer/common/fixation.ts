// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

export const FIXATION_STYLE_ID = "thorium-fixation-style";
export const FIXATION_ATTR = "data-thorium-fixation";
export const FIXATION_BOLD_CLASS = "thorium-fixation-bold";
export const FIXATION_REST_CLASS = "thorium-fixation-rest";
export const FIXATION_OPACITY_VAR = "--thorium-fixation-opacity";

export const FIXATION_SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "CODE",
    "PRE",
    "SVG",
    "MATH",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "OPTION",
    "KBD",
    "SAMP",
    "VAR",
    "RT",
    "RP",
]);

const BLOCK_BOUNDARY_TAGS = new Set([
    "ADDRESS",
    "ARTICLE",
    "ASIDE",
    "BLOCKQUOTE",
    "DD",
    "DETAILS",
    "DIV",
    "DL",
    "DT",
    "FIGCAPTION",
    "FIGURE",
    "FOOTER",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "HEADER",
    "LI",
    "MAIN",
    "NAV",
    "OL",
    "P",
    "SECTION",
    "SUMMARY",
    "TABLE",
    "TBODY",
    "TD",
    "TH",
    "THEAD",
    "TR",
    "UL",
]);

const SKIP_ELEMENT_IDS = new Set([
    "r2-dialog-popup",
    "r2-tts-popup",
    "r2-popup-dialog",
    "r2-highlight-container",
]);

export interface FixationOptions {
    strength: number;
    saccade: number;
    opacity: number;
}

export const DEFAULT_FIXATION_OPTIONS: FixationOptions = {
    strength: 3,
    saccade: 1,
    opacity: 1.0,
};

export interface CleanDomCoordinate {
    element: Element;
    childIndex: number;
    textOffset: number;
}

export interface CleanSelectionSnapshot {
    start: CleanDomCoordinate;
    end: CleanDomCoordinate;
}

const activeFixationOptions = new WeakMap<Document, FixationOptions>();

const WORD_REGEX = /\p{L}[\p{L}\p{M}]*/gu;
const GRAPHEME_CLUSTER_REGEX = /\p{L}\p{M}*|\P{M}\p{M}*/gu;

export function normalizeFixationOptions(opts: Partial<FixationOptions> = {}): FixationOptions {
    const rawStrength = typeof opts.strength === "number" && Number.isFinite(opts.strength)
        ? Math.round(opts.strength)
        : DEFAULT_FIXATION_OPTIONS.strength;
    const rawSaccade = typeof opts.saccade === "number" && Number.isFinite(opts.saccade)
        ? Math.round(opts.saccade)
        : DEFAULT_FIXATION_OPTIONS.saccade;
    const rawOpacity = typeof opts.opacity === "number" && Number.isFinite(opts.opacity)
        ? Math.round(opts.opacity * 100) / 100
        : DEFAULT_FIXATION_OPTIONS.opacity;

    return {
        strength: Math.min(5, Math.max(1, rawStrength)),
        saccade: Math.min(3, Math.max(1, rawSaccade)),
        opacity: Math.min(1.0, Math.max(0.6, rawOpacity)),
    };
}

/**
 * Split a word into Unicode base+combining-mark clusters so accented letters
 * and decomposed diacritics (e.g. NFD "e\u0301") are never split across spans.
 */
export function splitGraphemeClusters(word: string): string[] {
    if (!word) {
        return [];
    }
    const matches = word.match(GRAPHEME_CLUSTER_REGEX);
    return matches ? matches : Array.from(word);
}

/**
 * Compute how many leading grapheme clusters of a word should be bolded.
 * Short words (1–3 clusters) bold 1 cluster; longer words scale from ~35%
 * (strength 1) to ~55% (strength 5), never leaving a multi-cluster word
 * completely bold or completely unbolded.
 */
export function computeFixationLength(word: string, strength: number): number {
    const clusters = splitGraphemeClusters(word);
    const len = clusters.length;
    if (len <= 0) {
        return 0;
    }
    if (len <= 3) {
        return 1;
    }
    const clampedStrength = Math.min(5, Math.max(1, Math.round(strength)));
    const ratio = 0.30 + clampedStrength * 0.05; // 0.35 .. 0.55
    return Math.max(1, Math.min(len - 1, Math.ceil(len * ratio)));
}

export function splitWordForFixation(
    word: string,
    strength: number,
): { bold: string; rest: string } {
    const clusters = splitGraphemeClusters(word);
    const fixLen = computeFixationLength(word, strength);
    if (fixLen <= 0) {
        return { bold: "", rest: word };
    }
    return {
        bold: clusters.slice(0, fixLen).join(""),
        rest: clusters.slice(fixLen).join(""),
    };
}

export function isFixationElement(node: Node | null | undefined): node is HTMLElement {
    return !!node && node.nodeType === 1 && (node as Element).hasAttribute(FIXATION_ATTR);
}

export function isFixationActive(doc: Document): boolean {
    return activeFixationOptions.has(doc) || !!doc.querySelector(`[${FIXATION_ATTR}]`);
}

const XHTML_NS = "http://www.w3.org/1999/xhtml";

function createXhtmlElement(doc: Document, tagName: string): Element {
    if (typeof doc.createElementNS === "function") {
        return doc.createElementNS(XHTML_NS, tagName);
    }
    return doc.createElement(tagName);
}

function getDocumentBody(doc: Document): Element | null {
    return (
        doc.body ||
        (typeof doc.getElementsByTagNameNS === "function"
            ? doc.getElementsByTagNameNS(XHTML_NS, "body")[0] || null
            : null) ||
        doc.getElementsByTagName("body")[0] ||
        null
    );
}

function hasSkippedClass(el: Element): boolean {
    const cls = el.getAttribute("class") || (typeof el.className === "string" ? el.className : "");
    if (!cls) {
        return false;
    }
    return (
        cls.includes("r2-highlight") ||
        cls.includes("r2-css-highlight") ||
        cls.includes("R2_CLASS_HIGHLIGHT") ||
        cls.includes("R2_CSS_CLASS__") ||
        cls.includes("thorium-highlight") ||
        cls.includes("r2-popup-dialog")
    );
}

function shouldSkipAncestor(el: Element): boolean {
    const tag = el.tagName ? el.tagName.toUpperCase() : "";
    if (FIXATION_SKIP_TAGS.has(tag)) {
        return true;
    }
    const ns = el.namespaceURI || "";
    if (ns.includes("svg") || ns.includes("mathml")) {
        return true;
    }
    if (el.id && SKIP_ELEMENT_IDS.has(el.id)) {
        return true;
    }
    if (el.hasAttribute(FIXATION_ATTR) || el.hasAttribute("data-r2-highlight")) {
        return true;
    }
    const ce = el.getAttribute("contenteditable");
    if (ce === "" || ce === "true" || ce === "plaintext-only") {
        return true;
    }
    if (hasSkippedClass(el)) {
        return true;
    }
    return false;
}

function shouldSkipTextNode(textNode: Text, root: Element): boolean {
    const value = textNode.nodeValue;
    if (!value || !value.trim()) {
        return true;
    }
    WORD_REGEX.lastIndex = 0;
    if (!WORD_REGEX.test(value)) {
        return true;
    }
    let current: Element | null = textNode.parentElement;
    while (current && current !== root) {
        if (shouldSkipAncestor(current)) {
            return true;
        }
        current = current.parentElement;
    }
    return false;
}

function findBlockContainer(node: Node, root: Element): Element {
    let current: Element | null = node.parentElement;
    while (current && current !== root) {
        const tag = current.tagName ? current.tagName.toUpperCase() : "";
        if (BLOCK_BOUNDARY_TAGS.has(tag)) {
            return current;
        }
        current = current.parentElement;
    }
    return root;
}

function ensureFixationStyle(doc: Document, opacity: number): void {
    const cssText = [
        `.${FIXATION_BOLD_CLASS} { font-weight: 700 !important; }`,
        `.${FIXATION_REST_CLASS} { opacity: var(${FIXATION_OPACITY_VAR}, 1); }`,
    ].join("\n");

    let styleEl = doc.getElementById(FIXATION_STYLE_ID) as Element | null;
    if (!styleEl) {
        styleEl = createXhtmlElement(doc, "style");
        styleEl.setAttribute("id", FIXATION_STYLE_ID);
        const target =
            doc.head ||
            (typeof doc.getElementsByTagNameNS === "function"
                ? doc.getElementsByTagNameNS(XHTML_NS, "head")[0] || null
                : null) ||
            doc.documentElement;
        if (target) {
            target.appendChild(styleEl);
        }
    }
    if (styleEl.textContent !== cssText) {
        styleEl.textContent = cssText;
    }
    if (doc.documentElement && (doc.documentElement as HTMLElement).style) {
        (doc.documentElement as HTMLElement).style.setProperty(FIXATION_OPACITY_VAR, String(opacity));
    }
}

function createFixationSpan(doc: Document, className: string, text: string): Element {
    const span = createXhtmlElement(doc, "span");
    span.setAttribute("class", className);
    span.setAttribute(FIXATION_ATTR, "1");
    span.textContent = text;
    return span;
}

function isApostrophe(ch: string | undefined): boolean {
    return ch === "'" || ch === "\u2019";
}

/**
 * Apply reversible Fixation Reading wrapping to all eligible text nodes under
 * `doc.body`. Never mutates `innerHTML`; collects nodes before transforming.
 * Returns the number of wrapped words.
 */
export function applyFixation(doc: Document, opts: Partial<FixationOptions> = {}): number {
    const root = doc ? getDocumentBody(doc) : null;
    if (!doc || !root) {
        return 0;
    }
    const normalized = normalizeFixationOptions(opts);
    removeFixation(doc);
    ensureFixationStyle(doc, normalized.opacity);

    const textNodeFilter = 4; // NodeFilter.SHOW_TEXT
    const walker = doc.createTreeWalker(root, textNodeFilter, {
        acceptNode(node: Node): number {
            if (shouldSkipTextNode(node as Text, root)) {
                return 2; // NodeFilter.FILTER_REJECT
            }
            return 1; // NodeFilter.FILTER_ACCEPT
        },
    });

    const textNodes: Text[] = [];
    let currentNode = walker.nextNode();
    while (currentNode) {
        textNodes.push(currentNode as Text);
        currentNode = walker.nextNode();
    }

    const blockWordCounts = new WeakMap<Element, number>();
    let wrappedWordCount = 0;

    for (const textNode of textNodes) {
        const parent = textNode.parentNode;
        const text = textNode.nodeValue;
        if (!parent || !text) {
            continue;
        }

        const block = findBlockContainer(textNode, root);
        let wordIndex = blockWordCounts.get(block) ?? 0;

        WORD_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        let lastIndex = 0;
        let modified = false;
        const frag = doc.createDocumentFragment();

        while ((match = WORD_REGEX.exec(text)) !== null) {
            const word = match[0];
            const start = match.index;
            const end = start + word.length;

            if (start > lastIndex) {
                frag.appendChild(doc.createTextNode(text.slice(lastIndex, start)));
            }

            // Skip single-letter contraction suffixes such as "'t" or "'s"
            const clusters = splitGraphemeClusters(word);
            const prevChar = start > 0 ? text[start - 1] : undefined;
            const prevPrevChar = start > 1 ? text[start - 2] : undefined;
            const isContractionSuffix =
                clusters.length === 1 &&
                isApostrophe(prevChar) &&
                !!prevPrevChar &&
                /\p{L}/u.test(prevPrevChar);

            const shouldBold = !isContractionSuffix && (wordIndex % normalized.saccade === 0);
            if (!isContractionSuffix) {
                wordIndex++;
            }

            if (shouldBold) {
                const { bold, rest } = splitWordForFixation(word, normalized.strength);
                if (bold) {
                    frag.appendChild(createFixationSpan(doc, FIXATION_BOLD_CLASS, bold));
                    wrappedWordCount++;
                    modified = true;
                }
                if (rest) {
                    if (normalized.opacity < 1) {
                        frag.appendChild(createFixationSpan(doc, FIXATION_REST_CLASS, rest));
                    } else {
                        frag.appendChild(doc.createTextNode(rest));
                    }
                }
            } else {
                frag.appendChild(doc.createTextNode(word));
            }

            lastIndex = end;
        }

        blockWordCounts.set(block, wordIndex);

        if (!modified) {
            continue;
        }

        if (lastIndex < text.length) {
            frag.appendChild(doc.createTextNode(text.slice(lastIndex)));
        }
        parent.replaceChild(frag, textNode);
    }

    activeFixationOptions.set(doc, normalized);
    return wrappedWordCount;
}

/**
 * Unwrap all fixation spans, normalize affected parent nodes so the DOM returns
 * to its original merged text-node tree, and remove the injected stylesheet.
 */
export function removeFixation(doc: Document): number {
    if (!doc) {
        return 0;
    }

    const spans = Array.from(doc.querySelectorAll(`[${FIXATION_ATTR}]`));
    const affectedParents = new Set<Node>();

    for (let i = spans.length - 1; i >= 0; i--) {
        const span = spans[i];
        const parent = span.parentNode;
        if (!parent) {
            continue;
        }
        affectedParents.add(parent);
        const frag = doc.createDocumentFragment();
        while (span.firstChild) {
            frag.appendChild(span.firstChild);
        }
        parent.replaceChild(frag, span);
    }

    const body = getDocumentBody(doc);
    for (const parent of affectedParents) {
        if (parent.isConnected || parent === body) {
            parent.normalize();
        }
    }

    const styleEl = doc.getElementById(FIXATION_STYLE_ID);
    if (styleEl && styleEl.parentNode) {
        styleEl.parentNode.removeChild(styleEl);
    }
    if (doc.documentElement && (doc.documentElement as HTMLElement).style) {
        (doc.documentElement as HTMLElement).style.removeProperty(FIXATION_OPACITY_VAR);
    }
    activeFixationOptions.delete(doc);
    return spans.length;
}

function isVirtualTextPiece(node: Node): boolean {
    return node.nodeType === 3 || isFixationElement(node);
}

function getNodeTextLength(node: Node): number {
    if (node.nodeType === 3) {
        return node.nodeValue ? node.nodeValue.length : 0;
    }
    return node.textContent ? node.textContent.length : 0;
}

function getOffsetInsideVirtualPiece(piece: Node, targetNode: Node, targetOffset: number): number {
    if (piece === targetNode) {
        if (piece.nodeType === 3) {
            return targetOffset;
        }
        let acc = 0;
        const limit = Math.min(targetOffset, piece.childNodes.length);
        for (let i = 0; i < limit; i++) {
            acc += getNodeTextLength(piece.childNodes[i]);
        }
        return acc;
    }
    let acc = 0;
    for (let i = 0; i < piece.childNodes.length; i++) {
        const child = piece.childNodes[i];
        if (child === targetNode || child.contains(targetNode)) {
            return acc + getOffsetInsideVirtualPiece(child, targetNode, targetOffset);
        }
        acc += getNodeTextLength(child);
    }
    return acc;
}

/**
 * Map a live DOM `(node, offset)` coordinate inside a fixation-wrapped document
 * to its equivalent clean (unwrapped & normalized) `(element, childIndex, textOffset)`.
 */
export function mapNodeOffsetToClean(node: Node, offset: number): CleanDomCoordinate | undefined {
    let targetNode: Node = node;
    let targetOffset = offset;
    let parent: Element | null = node.nodeType === 1 ? (node as Element) : node.parentElement;

    // Bubble up if `node` is inside a fixation span.
    while (parent && isFixationElement(parent)) {
        const span = parent;
        parent = span.parentElement;
        if (!parent) {
            return undefined;
        }
        targetOffset = getOffsetInsideVirtualPiece(span, targetNode, targetOffset);
        targetNode = span;
    }

    if (!parent) {
        return undefined;
    }

    // If `targetNode` is the element itself (boundary offset between children).
    if (targetNode === parent) {
        const children = parent.childNodes;
        if (children.length === 0) {
            return { element: parent, childIndex: -1, textOffset: targetOffset };
        }
        const rawIdx = Math.min(targetOffset, children.length);
        if (rawIdx < children.length && isVirtualTextPiece(children[rawIdx])) {
            let cleanIdx = 0;
            let inRun = false;
            let textAcc = 0;
            for (let i = 0; i < rawIdx; i++) {
                if (isVirtualTextPiece(children[i])) {
                    if (!inRun) {
                        inRun = true;
                        textAcc = 0;
                    }
                    textAcc += getNodeTextLength(children[i]);
                } else {
                    if (inRun) {
                        cleanIdx++;
                        inRun = false;
                    }
                    cleanIdx++;
                }
            }
            return {
                element: parent,
                childIndex: cleanIdx,
                textOffset: inRun ? textAcc : 0,
            };
        }
        // Non-text element boundary: count logical children before rawIdx.
        let cleanIdx = 0;
        let inRun = false;
        for (let i = 0; i < rawIdx; i++) {
            if (isVirtualTextPiece(children[i])) {
                if (!inRun) {
                    inRun = true;
                }
            } else {
                if (inRun) {
                    cleanIdx++;
                    inRun = false;
                }
                cleanIdx++;
            }
        }
        if (inRun) {
            cleanIdx++;
        }
        return { element: parent, childIndex: -1, textOffset: cleanIdx };
    }

    const children = parent.childNodes;
    let cleanIdx = 0;
    let inRun = false;
    let textAcc = 0;
    for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (isVirtualTextPiece(child)) {
            if (!inRun) {
                inRun = true;
                textAcc = 0;
            }
            if (child === targetNode || child.contains(targetNode)) {
                return {
                    element: parent,
                    childIndex: cleanIdx,
                    textOffset: textAcc + (child === targetNode && child.nodeType === 3
                        ? targetOffset
                        : getOffsetInsideVirtualPiece(child, targetNode, targetOffset)),
                };
            }
            textAcc += getNodeTextLength(child);
        } else {
            if (inRun) {
                cleanIdx++;
                inRun = false;
            }
            if (child === targetNode) {
                return {
                    element: parent,
                    childIndex: cleanIdx,
                    textOffset: targetOffset,
                };
            }
            cleanIdx++;
        }
    }
    return undefined;
}

function resolveOffsetInsideVirtualPiece(piece: Node, offset: number): { node: Node; offset: number } | undefined {
    if (piece.nodeType === 3) {
        const len = piece.nodeValue ? piece.nodeValue.length : 0;
        return { node: piece, offset: Math.min(offset, len) };
    }
    let remaining = offset;
    let lastText: Node | undefined;
    for (let i = 0; i < piece.childNodes.length; i++) {
        const child = piece.childNodes[i];
        const len = getNodeTextLength(child);
        if (child.nodeType === 3) {
            lastText = child;
            if (remaining <= len) {
                return { node: child, offset: remaining };
            }
        } else if (remaining <= len) {
            const inner = resolveOffsetInsideVirtualPiece(child, remaining);
            if (inner) {
                return inner;
            }
        }
        remaining -= len;
    }
    if (lastText) {
        return { node: lastText, offset: lastText.nodeValue ? lastText.nodeValue.length : 0 };
    }
    return undefined;
}

/**
 * Reverse mapping: resolve a clean (unwrapped) `(parentElement, childIndex, textOffset)`
 * coordinate directly onto a live DOM `(node, offset)` inside a fixation-wrapped element
 * without mutating the DOM.
 */
export function resolveCleanChildOffsetToDom(
    parentElement: Element,
    cleanChildIndex: number,
    cleanOffset: number,
): { node: Node; offset: number } | undefined {
    const children = parentElement.childNodes;
    if (cleanChildIndex < 0) {
        let logicalIdx = 0;
        let inRun = false;
        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (isVirtualTextPiece(child)) {
                if (!inRun) {
                    if (logicalIdx === cleanOffset) {
                        return { node: parentElement, offset: i };
                    }
                    inRun = true;
                }
            } else {
                if (inRun) {
                    logicalIdx++;
                    inRun = false;
                }
                if (logicalIdx === cleanOffset) {
                    return { node: parentElement, offset: i };
                }
                logicalIdx++;
            }
        }
        return { node: parentElement, offset: children.length };
    }

    let logicalIdx = 0;
    let i = 0;
    while (i < children.length) {
        const child = children[i];
        if (isVirtualTextPiece(child)) {
            const runStart = i;
            let remaining = cleanOffset;
            let lastResolved: { node: Node; offset: number } | undefined;
            while (i < children.length && isVirtualTextPiece(children[i])) {
                if (logicalIdx === cleanChildIndex) {
                    const piece = children[i];
                    const pieceLen = getNodeTextLength(piece);
                    const candidate = resolveOffsetInsideVirtualPiece(piece, remaining);
                    if (candidate) {
                        lastResolved = candidate;
                    }
                    if (remaining <= pieceLen) {
                        return candidate;
                    }
                    remaining -= pieceLen;
                }
                i++;
            }
            if (logicalIdx === cleanChildIndex) {
                return lastResolved || { node: parentElement, offset: runStart };
            }
            logicalIdx++;
        } else {
            if (logicalIdx === cleanChildIndex) {
                return { node: child, offset: cleanOffset };
            }
            logicalIdx++;
            i++;
        }
    }
    return undefined;
}

function buildRangeFromCleanSnapshot(doc: Document, snap: CleanSelectionSnapshot): Range | undefined {
    const startDom = resolveCleanChildOffsetToDom(snap.start.element, snap.start.childIndex, snap.start.textOffset);
    const endDom = resolveCleanChildOffsetToDom(snap.end.element, snap.end.childIndex, snap.end.textOffset);
    if (!startDom || !endDom) {
        return undefined;
    }
    const range = doc.createRange();
    range.setStart(startDom.node, startDom.offset);
    range.setEnd(endDom.node, endDom.offset);
    return range;
}

/**
 * Temporarily unwrap fixation spans synchronously so Readium selection/range
 * serializers produce byte-identical CSS selectors, XPaths, CFIs, and offsets,
 * then re-apply fixation and restore the user's visual selection.
 */
export function withUnwrappedFixationPreservingSelection<T>(
    doc: Document,
    fn: (cleanRange: Range | undefined) => T,
): T {
    if (!isFixationActive(doc)) {
        return fn(undefined);
    }

    const savedOptions = activeFixationOptions.get(doc) ?? DEFAULT_FIXATION_OPTIONS;
    const win = doc.defaultView;
    const selection = win ? win.getSelection() : null;
    let snapshot: CleanSelectionSnapshot | undefined;

    if (selection && selection.rangeCount > 0) {
        const liveRange = selection.getRangeAt(0);
        const start = mapNodeOffsetToClean(liveRange.startContainer, liveRange.startOffset);
        const end = mapNodeOffsetToClean(liveRange.endContainer, liveRange.endOffset);
        if (start && end) {
            snapshot = { start, end };
        }
    }

    removeFixation(doc);
    try {
        const cleanRange = snapshot ? buildRangeFromCleanSnapshot(doc, snapshot) : undefined;
        return fn(cleanRange);
    } finally {
        applyFixation(doc, savedOptions);
        if (selection && snapshot) {
            const restored = buildRangeFromCleanSnapshot(doc, snapshot);
            if (restored) {
                selection.removeAllRanges();
                selection.addRange(restored);
            }
        }
    }
}
