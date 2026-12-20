// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

import { describe, expect, it } from "@jest/globals";
import { JSDOM } from "jsdom";

import {
    applyFixation,
    computeFixationLength,
    FIXATION_ATTR,
    FIXATION_BOLD_CLASS,
    FIXATION_OPACITY_VAR,
    FIXATION_REST_CLASS,
    FIXATION_STYLE_ID,
    isFixationActive,
    mapNodeOffsetToClean,
    normalizeFixationOptions,
    removeFixation,
    resolveCleanChildOffsetToDom,
    splitWordForFixation,
    withUnwrappedFixationPreservingSelection,
} from "readium-desktop/common/reading/fixation";

describe("Fixation Reading calculator", () => {
    it("clamps options to supported ranges", () => {
        expect(normalizeFixationOptions({ strength: 0, saccade: 0, opacity: 0.2 })).toEqual({
            strength: 1,
            saccade: 1,
            opacity: 0.6,
        });
        expect(normalizeFixationOptions({ strength: 99, saccade: 10, opacity: 2.0 })).toEqual({
            strength: 5,
            saccade: 3,
            opacity: 1.0,
        });
    });

    it("bolds 1 cluster for 1-3 letter words across strengths", () => {
        for (let strength = 1; strength <= 5; strength++) {
            expect(computeFixationLength("a", strength)).toBe(1);
            expect(computeFixationLength("to", strength)).toBe(1);
            expect(computeFixationLength("the", strength)).toBe(1);
        }
    });

    it("scales fixation length monotonically with strength on longer words", () => {
        const lengths = [1, 2, 3, 4, 5].map((s) => computeFixationLength("understanding", s));
        for (let i = 1; i < lengths.length; i++) {
            expect(lengths[i]).toBeGreaterThanOrEqual(lengths[i - 1]);
        }
        expect(lengths[0]).toBeGreaterThanOrEqual(4);
        expect(lengths[4]).toBeLessThan("understanding".length);
    });

    it("preserves Spanish/Unicode accented letters and NFD combining marks", () => {
        const nfc = splitWordForFixation("corazón", 3);
        expect(nfc.bold + nfc.rest).toBe("corazón");
        expect(nfc.bold.length).toBeGreaterThan(0);
        expect(nfc.rest.length).toBeGreaterThan(0);

        const pinguino = splitWordForFixation("pingüino", 3);
        expect(pinguino.bold + pinguino.rest).toBe("pingüino");

        const arbol = splitWordForFixation("árbol", 3);
        expect(arbol.bold + arbol.rest).toBe("árbol");

        // NFD decomposed "cafe\u0301" must keep combining acute accent attached to "e".
        const nfd = splitWordForFixation("cafe\u0301", 5);
        expect(nfd.bold + nfd.rest).toBe("cafe\u0301");
        expect(nfd.rest.startsWith("\u0301")).toBe(false);
    });
});

describe("Fixation Reading DOM transforms", () => {
    it("round-trips applyFixation -> removeFixation with identical text and childNodes length", () => {
        const html = `
            <!DOCTYPE html>
            <html>
                <head><title>Test</title></head>
                <body>
                    <p id="p1">El corazón del pingüino bajo el árbol café — 2026, well-known &amp; don't stop.</p>
                    <p id="p2">Mixed <em>emphasized text</em> and plain trailing text.</p>
                    <pre id="pre1">const x = "untouched code";</pre>
                    <p id="p3">Inline <code id="code1">functionName()</code> remains intact.</p>
                    <svg id="svg1"><text>SVG label</text></svg>
                    <math id="math1"><mi>alpha</mi></math>
                    <div id="edit1" contenteditable="true">Editable words stay plain.</div>
                    <p id="p4"><ruby>漢字<rt>かんじ</rt><rp>(</rp></ruby> lectura</p>
                </body>
            </html>
        `;
        const dom = new JSDOM(html);
        const doc = dom.window.document;
        const p1 = doc.getElementById("p1")!;
        const p2 = doc.getElementById("p2")!;
        const p3 = doc.getElementById("p3")!;
        const p4 = doc.getElementById("p4")!;
        const pre1 = doc.getElementById("pre1")!;
        const code1 = doc.getElementById("code1")!;
        const svg1 = doc.getElementById("svg1")!;
        const math1 = doc.getElementById("math1")!;
        const edit1 = doc.getElementById("edit1")!;

        const snapshot = {
            bodyText: doc.body.textContent,
            p1Len: p1.childNodes.length,
            p2Len: p2.childNodes.length,
            p3Len: p3.childNodes.length,
            p4Len: p4.childNodes.length,
            pre1Html: pre1.innerHTML,
            code1Html: code1.innerHTML,
            svg1Html: svg1.innerHTML,
            math1Html: math1.innerHTML,
            edit1Html: edit1.innerHTML,
        };

        const wrappedCount = applyFixation(doc, { strength: 3, saccade: 1, opacity: 1.0 });
        expect(wrappedCount).toBeGreaterThan(10);
        expect(isFixationActive(doc)).toBe(true);
        expect(doc.getElementById(FIXATION_STYLE_ID)).not.toBeNull();
        expect(doc.documentElement.style.getPropertyValue(FIXATION_OPACITY_VAR)).toBe("1");

        // Protected elements must remain completely untouched.
        expect(pre1.innerHTML).toBe(snapshot.pre1Html);
        expect(code1.innerHTML).toBe(snapshot.code1Html);
        expect(svg1.innerHTML).toBe(snapshot.svg1Html);
        expect(math1.innerHTML).toBe(snapshot.math1Html);
        expect(edit1.innerHTML).toBe(snapshot.edit1Html);
        expect(p4.querySelector("rt")?.querySelector(`[${FIXATION_ATTR}]`)).toBeNull();
        expect(p4.querySelector("rp")?.querySelector(`[${FIXATION_ATTR}]`)).toBeNull();

        // Text content must remain identical even while wrapped.
        expect(doc.body.textContent).toBe(snapshot.bodyText);

        // Unbolded contraction suffix "'t" should not produce a fixation span around "t".
        const boldSpans = Array.from(p1.querySelectorAll(`.${FIXATION_BOLD_CLASS}`)).map((s) => s.textContent);
        expect(boldSpans).not.toContain("t");

        removeFixation(doc);
        expect(isFixationActive(doc)).toBe(false);
        expect(doc.getElementById(FIXATION_STYLE_ID)).toBeNull();
        expect(doc.documentElement.style.getPropertyValue(FIXATION_OPACITY_VAR)).toBe("");
        expect(doc.querySelectorAll(`[${FIXATION_ATTR}]`).length).toBe(0);
        expect(doc.body.textContent).toBe(snapshot.bodyText);
        expect(p1.childNodes.length).toBe(snapshot.p1Len);
        expect(p2.childNodes.length).toBe(snapshot.p2Len);
        expect(p3.childNodes.length).toBe(snapshot.p3Len);
        expect(p4.childNodes.length).toBe(snapshot.p4Len);
    });

    it("applies saccade step and suffix opacity spans cleanly", () => {
        const dom = new JSDOM("<!DOCTYPE html><html><head></head><body><p id='p'>one two three four five six</p></body></html>");
        const doc = dom.window.document;
        const p = doc.getElementById("p")!;

        applyFixation(doc, { strength: 3, saccade: 2, opacity: 0.75 });
        const boldWords = Array.from(p.querySelectorAll(`.${FIXATION_BOLD_CLASS}`)).map((el) => el.textContent);
        expect(boldWords).toEqual(["o", "thr", "fi"]);
        expect(p.querySelectorAll(`.${FIXATION_REST_CLASS}`).length).toBe(3);
        expect(doc.documentElement.style.getPropertyValue(FIXATION_OPACITY_VAR)).toBe("0.75");

        removeFixation(doc);
        expect(p.childNodes.length).toBe(1);
        expect(p.textContent).toBe("one two three four five six");
    });

    it("maps clean DOM offsets across fixation spans and preserves selection in withUnwrappedFixationPreservingSelection", () => {
        const dom = new JSDOM("<!DOCTYPE html><html><head></head><body><p id='p'>Hello <em>beautiful</em> world today</p></body></html>");
        const doc = dom.window.document;
        const p = doc.getElementById("p")!;
        const cleanExpected = " world today";

        applyFixation(doc, { strength: 3, saccade: 1, opacity: 0.8 });

        // Clean child 2 of <p> is " world today"; offset 1 -> "w", offset 6 -> " ".
        const resolvedStart = resolveCleanChildOffsetToDom(p, 2, 1)!;
        const resolvedEnd = resolveCleanChildOffsetToDom(p, 2, 6)!;
        expect(resolvedStart.node.nodeType).toBe(3);
        expect(resolvedEnd.node.nodeType).toBe(3);

        const mappedStart = mapNodeOffsetToClean(resolvedStart.node, resolvedStart.offset);
        const mappedEnd = mapNodeOffsetToClean(resolvedEnd.node, resolvedEnd.offset);
        expect(mappedStart).toEqual({ element: p, childIndex: 2, textOffset: 1 });
        expect(mappedEnd).toEqual({ element: p, childIndex: 2, textOffset: 6 });

        const sel = dom.window.getSelection()!;
        const liveRange = doc.createRange();
        liveRange.setStart(resolvedStart.node, resolvedStart.offset);
        liveRange.setEnd(resolvedEnd.node, resolvedEnd.offset);
        sel.removeAllRanges();
        sel.addRange(liveRange);

        const extracted = withUnwrappedFixationPreservingSelection(doc, (cleanRange) => {
            expect(isFixationActive(doc)).toBe(false);
            expect(cleanRange).toBeDefined();
            expect(cleanRange!.startContainer).toBe(p.childNodes[2]);
            expect(p.childNodes[2].nodeValue).toBe(cleanExpected);
            expect(cleanRange!.startOffset).toBe(1);
            expect(cleanRange!.endOffset).toBe(6);
            return cleanRange!.toString();
        });

        expect(extracted).toBe("world");
        expect(isFixationActive(doc)).toBe(true);
        expect(dom.window.getSelection()!.toString()).toBe("world");
    });

    it("round-trips cleanly in XHTML (application/xhtml+xml) EPUB documents", () => {
        const xhtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>Capítulo 1</title></head>
  <body>
    <p id="p1">El corazón del pingüino bajo el árbol café.</p>
  </body>
</html>`;
        const dom = new JSDOM(xhtml, { contentType: "application/xhtml+xml" });
        const doc = dom.window.document;
        const p1 = doc.getElementById("p1")!;
        const origText = p1.textContent;
        const origChildren = p1.childNodes.length;

        const count = applyFixation(doc, { strength: 3, saccade: 1, opacity: 0.85 });
        expect(count).toBeGreaterThan(5);
        expect(p1.textContent).toBe(origText);
        expect(doc.getElementById(FIXATION_STYLE_ID)).not.toBeNull();

        removeFixation(doc);
        expect(p1.textContent).toBe(origText);
        expect(p1.childNodes.length).toBe(origChildren);
        expect(isFixationActive(doc)).toBe(false);
    });
});
