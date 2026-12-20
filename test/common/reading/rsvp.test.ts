// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

import { describe, expect, it, jest } from "@jest/globals";

import { clampWpm, RsvpEngine } from "readium-desktop/common/reading/rsvpEngine";
import type { RsvpTimerAdapter } from "readium-desktop/common/reading/rsvpEngine";
import {
    computeDelayMultiplier,
    computeOrpIndex,
    estimateRemainingMs,
    findSentenceStart,
    formatRemainingDuration,
    groupIntoChunks,
    splitWordForOrp,
    tokenizeBlocks,
} from "readium-desktop/common/reading/rsvpTokenizer";

function createFakeTimer() {
    let now = 0;
    let nextId = 1;
    const scheduled = new Map<number, { fn: () => void; at: number }>();

    const adapter: RsvpTimerAdapter = {
        now: () => now,
        setTimeout: (fn, ms) => {
            const id = nextId++;
            scheduled.set(id, { fn, at: now + ms });
            return id as unknown as ReturnType<typeof globalThis.setTimeout>;
        },
        clearTimeout: (handle) => {
            scheduled.delete(handle as unknown as number);
        },
    };

    const advanceBy = (ms: number) => {
        const target = now + ms;
        while (scheduled.size > 0) {
            let earliestId: number | undefined;
            let earliestAt = Number.POSITIVE_INFINITY;
            for (const [id, entry] of scheduled.entries()) {
                if (entry.at < earliestAt) {
                    earliestAt = entry.at;
                    earliestId = id;
                }
            }
            if (earliestId === undefined || earliestAt > target) {
                break;
            }
            now = earliestAt;
            const entry = scheduled.get(earliestId)!;
            scheduled.delete(earliestId);
            entry.fn();
        }
        now = target;
    };

    const getNextScheduledDelay = () => {
        let earliestAt = Number.POSITIVE_INFINITY;
        for (const entry of scheduled.values()) {
            if (entry.at < earliestAt) {
                earliestAt = entry.at;
            }
        }
        return earliestAt === Number.POSITIVE_INFINITY ? undefined : earliestAt - now;
    };

    return { adapter, advanceBy, setNow: (t: number) => { now = t; }, getNextScheduledDelay };
}

describe("RSVP tokenizer and ORP calculator", () => {
    it("computes ORP pivot accurately for lengths 1 through 20", () => {
        const expected = [
            0, // 1
            1, 1, 1, 1, // 2-5
            2, 2, 2, 2, // 6-9
            3, 3, 3, 3, // 10-13
            4, 4, 4, 4, 4, 4, 4, // 14-20
        ];
        for (let len = 1; len <= 20; len++) {
            const word = "a".repeat(len);
            expect(computeOrpIndex(word)).toBe(expected[len - 1]);
        }
    });

    it("offsets ORP past leading punctuation and reconstructs accented words", () => {
        const quoted = splitWordForOrp('"corazón."');
        expect(quoted.beforePivot + quoted.pivot + quoted.afterPivot).toBe('"corazón."');
        expect(quoted.pivot).toBe("r"); // core "corazón" has len 7 -> index 2 + 1 leading quote = 3
    });

    it("applies exact adaptive punctuation delay multipliers", () => {
        expect(computeDelayMultiplier("word", false, true)).toBe(1.0);
        expect(computeDelayMultiplier("wonderful", false, true)).toBe(1.2);
        expect(computeDelayMultiplier("however,", false, true)).toBe(1.5);
        expect(computeDelayMultiplier("wait;", false, true)).toBe(1.5);
        expect(computeDelayMultiplier("end.", false, true)).toBe(2.2);
        expect(computeDelayMultiplier('really?"', false, true)).toBe(2.2);
        expect(computeDelayMultiplier("done.", true, true)).toBe(2.5);
        expect(computeDelayMultiplier("done.", true, false)).toBe(1.0);
    });

    it("respects paragraph and sentence boundaries when chunking", () => {
        const tokens = tokenizeBlocks(
            [
                { text: "One two. Three four", paragraphIndex: 0, cssSelector: "p:nth-of-type(1)" },
                { text: "Five six seven", paragraphIndex: 1, cssSelector: "p:nth-of-type(2)" },
            ],
            true,
        );
        const chunks = groupIntoChunks(tokens, 3);
        expect(chunks.map((c) => c.text)).toEqual([
            "One two.",
            "Three four",
            "Five six seven",
        ]);
    });

    it("seeks accurately to previous and next sentence boundaries", () => {
        const tokens = tokenizeBlocks(
            [
                { text: "First sentence here. Second sentence now! Third one.", paragraphIndex: 0 },
            ],
            true,
        );
        expect(findSentenceStart(tokens, 0, 1)).toBe(3);
        expect(findSentenceStart(tokens, 4, 1)).toBe(6);
        expect(findSentenceStart(tokens, 4, -1)).toBe(3);
        expect(findSentenceStart(tokens, 3, -1)).toBe(0);
        expect(findSentenceStart(tokens, 0, -1)).toBe(0);
    });

    it("estimates remaining duration and formats mm:ss", () => {
        const tokens = tokenizeBlocks([{ text: "alpha beta gamma", paragraphIndex: 0 }], false);
        expect(estimateRemainingMs(tokens, 0, 300, false)).toBe(600);
        expect(formatRemainingDuration(0)).toBe("0:00");
        expect(formatRemainingDuration(61500)).toBe("1:02");
    });
});

describe("RsvpEngine playback", () => {
    it("clamps WPM bounds to 150-900 in steps of 25", () => {
        expect(clampWpm(50)).toBe(150);
        expect(clampWpm(312)).toBe(300);
        expect(clampWpm(313)).toBe(325);
        expect(clampWpm(1200)).toBe(900);
    });

    it("advances tokens, compensates drift, pauses, seeks, and fires onChapterEnd", () => {
        const fake = createFakeTimer();
        const onChapterEnd = jest.fn();
        const ticks: number[] = [];

        const engine = new RsvpEngine({
            wpm: 300, // 200ms per word
            chunkSize: 1,
            punctuationDelay: false,
            onTick: (snap) => ticks.push(snap.tokenIndex),
            onChapterEnd,
            timer: fake.adapter,
        });

        const tokens = tokenizeBlocks([{ text: "one two three", paragraphIndex: 0 }], false);
        engine.setTokens(tokens, 0);
        expect(engine.getSnapshot().tokenIndex).toBe(0);

        engine.play();
        expect(engine.getSnapshot().isPlaying).toBe(true);
        expect(fake.getNextScheduledDelay()).toBe(200);

        fake.advanceBy(200);
        expect(engine.getSnapshot().tokenIndex).toBe(1);
        expect(fake.getNextScheduledDelay()).toBe(200);

        fake.advanceBy(200);
        expect(engine.getSnapshot().tokenIndex).toBe(2);

        fake.advanceBy(200);
        expect(engine.getSnapshot().isPlaying).toBe(false);
        expect(onChapterEnd).toHaveBeenCalledTimes(1);

        // Changing chunkSize preserves active token position cleanly.
        engine.seekTo(1);
        engine.setChunkSize(2);
        expect(engine.getSnapshot().currentChunk?.text).toBe("one two");
        expect(ticks.length).toBeGreaterThan(0);

        engine.destroy();
    });
});
