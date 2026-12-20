// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

export interface RsvpBlock {
    text: string;
    paragraphIndex: number;
    cssSelector?: string;
}

export interface RsvpToken {
    word: string;
    orpIndex: number;
    delayMultiplier: number;
    paragraphIndex: number;
    charOffset: number;
    cssSelector?: string;
    isSentenceEnd: boolean;
    isParagraphStart: boolean;
    isParagraphEnd: boolean;
}

export interface RsvpChunk {
    tokens: RsvpToken[];
    text: string;
    orpIndex: number;
    delayMultiplier: number;
    paragraphIndex: number;
    startTokenIndex: number;
    endTokenIndex: number;
    cssSelector?: string;
}

const LEADING_PUNCT_REGEX = /^[^\p{L}\p{N}]+/u;
const TRAILING_CLOSERS_REGEX = /["'\u201D\u2019\u00BB\u203A)\]}]+$/u;
const SENTENCE_END_CHAR_REGEX = /[.!?\u2026]$/;
const CLAUSE_PUNCT_CHAR_REGEX = /[,;:\u2014\u2013]$/;

/**
 * Compute the Optimal Recognition Point (ORP) character index for a word
 * using the standard Spritz/OpenSpritz length curve, adjusting past any
 * leading quotation marks or opening punctuation.
 */
export function computeOrpIndex(word: string): number {
    if (!word) {
        return 0;
    }
    const chars = Array.from(word);
    const leadingMatch = word.match(LEADING_PUNCT_REGEX);
    const leadingCount = leadingMatch ? Array.from(leadingMatch[0]).length : 0;
    const trailingStripped = word.replace(LEADING_PUNCT_REGEX, "").replace(TRAILING_CLOSERS_REGEX, "");
    const coreLen = Array.from(trailingStripped).length;

    if (coreLen === 0) {
        return Math.min(Math.floor(chars.length / 2), Math.max(0, chars.length - 1));
    }

    let corePivot: number;
    if (coreLen <= 1) {
        corePivot = 0;
    } else if (coreLen <= 5) {
        corePivot = 1;
    } else if (coreLen <= 9) {
        corePivot = 2;
    } else if (coreLen <= 13) {
        corePivot = 3;
    } else {
        corePivot = 4;
    }

    return Math.min(leadingCount + corePivot, chars.length - 1);
}

export function splitWordForOrp(word: string): {
    beforePivot: string;
    pivot: string;
    afterPivot: string;
    orpIndex: number;
} {
    if (!word) {
        return { beforePivot: "", pivot: "", afterPivot: "", orpIndex: 0 };
    }
    const chars = Array.from(word);
    const orpIndex = computeOrpIndex(word);
    return {
        beforePivot: chars.slice(0, orpIndex).join(""),
        pivot: chars[orpIndex] ?? "",
        afterPivot: chars.slice(orpIndex + 1).join(""),
        orpIndex,
    };
}

export function isSentenceEndingWord(word: string): boolean {
    if (!word) {
        return false;
    }
    const stripped = word.replace(TRAILING_CLOSERS_REGEX, "");
    return SENTENCE_END_CHAR_REGEX.test(stripped);
}

export function isClauseEndingWord(word: string): boolean {
    if (!word) {
        return false;
    }
    const stripped = word.replace(TRAILING_CLOSERS_REGEX, "");
    return CLAUSE_PUNCT_CHAR_REGEX.test(stripped);
}

/**
 * Compute adaptive pause multiplier for a word token:
 *   - paragraph boundary: 2.5x
 *   - sentence end (. ! ? …): 2.2x
 *   - clause pause (, ; : — –): 1.5x
 *   - long word (> 8 chars): 1.2x
 *   - default: 1.0x
 */
export function computeDelayMultiplier(
    word: string,
    isParagraphEnd: boolean,
    enablePunctuationDelay: boolean,
): number {
    if (!enablePunctuationDelay) {
        return 1.0;
    }
    let multiplier = 1.0;
    const strippedLen = Array.from(word.replace(/[^\p{L}\p{N}]/gu, "")).length;
    if (strippedLen > 8) {
        multiplier = Math.max(multiplier, 1.2);
    }
    if (isClauseEndingWord(word)) {
        multiplier = Math.max(multiplier, 1.5);
    }
    if (isSentenceEndingWord(word)) {
        multiplier = Math.max(multiplier, 2.2);
    }
    if (isParagraphEnd) {
        multiplier = Math.max(multiplier, 2.5);
    }
    return multiplier;
}

export function tokenizeBlocks(
    blocks: RsvpBlock[],
    enablePunctuationDelay = true,
): RsvpToken[] {
    const tokens: RsvpToken[] = [];
    const wordMatcher = /\S+/g;

    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        const block = blocks[bIdx];
        if (!block || !block.text) {
            continue;
        }
        const blockWords: Array<{ word: string; charOffset: number }> = [];
        wordMatcher.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = wordMatcher.exec(block.text)) !== null) {
            blockWords.push({ word: match[0], charOffset: match.index });
        }

        const hasFollowingBlock = bIdx < blocks.length - 1;
        for (let wIdx = 0; wIdx < blockWords.length; wIdx++) {
            const { word, charOffset } = blockWords[wIdx];
            const isParagraphStart = wIdx === 0;
            const isParagraphEnd = wIdx === blockWords.length - 1 && hasFollowingBlock;
            const isSentenceEnd = isSentenceEndingWord(word);
            tokens.push({
                word,
                orpIndex: computeOrpIndex(word),
                delayMultiplier: computeDelayMultiplier(word, isParagraphEnd, enablePunctuationDelay),
                paragraphIndex: block.paragraphIndex,
                charOffset,
                cssSelector: block.cssSelector,
                isSentenceEnd,
                isParagraphStart,
                isParagraphEnd,
            });
        }
    }

    return tokens;
}

export function groupIntoChunks(tokens: RsvpToken[], chunkSize: number): RsvpChunk[] {
    const size = Math.min(3, Math.max(1, Math.round(chunkSize)));
    const chunks: RsvpChunk[] = [];
    let i = 0;

    while (i < tokens.length) {
        const first = tokens[i];
        const group: RsvpToken[] = [first];
        let j = i + 1;
        while (
            j < tokens.length &&
            group.length < size &&
            tokens[j].paragraphIndex === first.paragraphIndex &&
            !tokens[j - 1].isSentenceEnd
        ) {
            group.push(tokens[j]);
            j++;
        }

        const text = group.map((t) => t.word).join(" ");
        const lastToken = group[group.length - 1];
        const baseDelay = group.reduce((max, t) => Math.max(max, t.delayMultiplier), 1.0);
        // Scale display time slightly for multi-word chunks so effective WPM holds.
        const chunkDelay = group.length === 1 ? baseDelay : Math.max(baseDelay, 1.0) * group.length * 0.92;

        chunks.push({
            tokens: group,
            text,
            orpIndex: computeOrpIndex(text),
            delayMultiplier: chunkDelay,
            paragraphIndex: first.paragraphIndex,
            startTokenIndex: i,
            endTokenIndex: j - 1,
            cssSelector: lastToken.cssSelector || first.cssSelector,
        });
        i = j;
    }

    return chunks;
}

export function findTokenIndexForParagraph(tokens: RsvpToken[], paragraphIndex: number): number {
    if (tokens.length === 0 || paragraphIndex <= 0) {
        return 0;
    }
    const found = tokens.findIndex((t) => t.paragraphIndex >= paragraphIndex);
    return found === -1 ? 0 : found;
}

/**
 * Find the start of the previous or next sentence relative to `currentIndex`.
 */
export function findSentenceStart(
    tokens: RsvpToken[],
    currentIndex: number,
    direction: -1 | 1,
): number {
    if (tokens.length === 0) {
        return 0;
    }
    const idx = Math.min(tokens.length - 1, Math.max(0, currentIndex));

    if (direction === 1) {
        for (let i = idx; i < tokens.length - 1; i++) {
            if (tokens[i].isSentenceEnd || tokens[i].isParagraphEnd) {
                return i + 1;
            }
        }
        return tokens.length - 1;
    }

    // Seeking backward: first find start of current sentence.
    let currentSentenceStart = 0;
    for (let i = idx - 1; i >= 0; i--) {
        if (tokens[i].isSentenceEnd || tokens[i].isParagraphEnd) {
            currentSentenceStart = i + 1;
            break;
        }
    }
    if (idx > currentSentenceStart) {
        return currentSentenceStart;
    }
    if (currentSentenceStart === 0) {
        return 0;
    }
    // Already at the start of a sentence; jump to the start of the previous sentence.
    for (let i = currentSentenceStart - 2; i >= 0; i--) {
        if (tokens[i].isSentenceEnd || tokens[i].isParagraphEnd) {
            return i + 1;
        }
    }
    return 0;
}

export function estimateRemainingMs(
    tokens: RsvpToken[],
    currentIndex: number,
    wpm: number,
    enablePunctuationDelay: boolean,
): number {
    if (tokens.length === 0 || currentIndex >= tokens.length) {
        return 0;
    }
    const clampedWpm = Math.min(900, Math.max(150, wpm));
    const baseMs = 60000 / clampedWpm;
    let total = 0;
    for (let i = Math.max(0, currentIndex); i < tokens.length; i++) {
        const mult = enablePunctuationDelay ? tokens[i].delayMultiplier : 1.0;
        total += baseMs * mult;
    }
    return Math.round(total);
}

export function formatRemainingDuration(ms: number): string {
    if (ms <= 0) {
        return "0:00";
    }
    const totalSeconds = Math.ceil(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
}
