// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

import {
    estimateRemainingMs,
    findSentenceStart,
    groupIntoChunks,
    RsvpChunk,
    RsvpToken,
} from "./rsvpTokenizer";

export const RSVP_MIN_WPM = 150;
export const RSVP_MAX_WPM = 900;
export const RSVP_WPM_STEP = 25;

export interface RsvpEngineSnapshot {
    isPlaying: boolean;
    wpm: number;
    chunkSize: number;
    punctuationDelay: boolean;
    tokenIndex: number;
    totalTokens: number;
    chunkIndex: number;
    totalChunks: number;
    currentChunk: RsvpChunk | undefined;
    remainingMs: number;
}

export interface RsvpTimerAdapter {
    now: () => number;
    setTimeout: (fn: () => void, ms: number) => ReturnType<typeof globalThis.setTimeout>;
    clearTimeout: (handle: ReturnType<typeof globalThis.setTimeout>) => void;
}

export interface RsvpEngineOptions {
    wpm?: number;
    chunkSize?: number;
    punctuationDelay?: boolean;
    onTick?: (snapshot: RsvpEngineSnapshot) => void;
    onChapterEnd?: () => void;
    timer?: RsvpTimerAdapter;
}

const defaultTimerAdapter: RsvpTimerAdapter = {
    now: () => (typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now()),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

export function clampWpm(wpm: number): number {
    if (!Number.isFinite(wpm)) {
        return 300;
    }
    return Math.min(RSVP_MAX_WPM, Math.max(RSVP_MIN_WPM, Math.round(wpm / RSVP_WPM_STEP) * RSVP_WPM_STEP));
}

export function clampChunkSize(chunkSize: number): number {
    if (!Number.isFinite(chunkSize)) {
        return 1;
    }
    return Math.min(3, Math.max(1, Math.round(chunkSize)));
}

/**
 * Drift-compensated RSVP playback engine using `performance.now()`.
 * Supports chunking, adaptive punctuation pacing, sentence seeking, and
 * clean teardown without mutating any DOM.
 */
export class RsvpEngine {
    private tokens: RsvpToken[] = [];
    private chunks: RsvpChunk[] = [];
    private chunkIndex = 0;
    private isPlaying = false;
    private wpm: number;
    private chunkSize: number;
    private punctuationDelay: boolean;
    private timerHandle: ReturnType<typeof globalThis.setTimeout> | undefined;
    private expectedNextAt = 0;
    private readonly timer: RsvpTimerAdapter;
    private readonly onTick?: (snapshot: RsvpEngineSnapshot) => void;
    private readonly onChapterEnd?: () => void;

    constructor(options: RsvpEngineOptions = {}) {
        this.wpm = clampWpm(options.wpm ?? 300);
        this.chunkSize = clampChunkSize(options.chunkSize ?? 1);
        this.punctuationDelay = options.punctuationDelay ?? true;
        this.onTick = options.onTick;
        this.onChapterEnd = options.onChapterEnd;
        this.timer = options.timer ?? defaultTimerAdapter;
    }

    public setTokens(tokens: RsvpToken[], startTokenIndex = 0): void {
        this.pause();
        this.tokens = tokens;
        this.rebuildChunks(startTokenIndex);
        this.emit();
    }

    public setWpm(wpm: number): void {
        const next = clampWpm(wpm);
        if (next === this.wpm) {
            return;
        }
        this.wpm = next;
        if (this.isPlaying) {
            this.expectedNextAt = this.timer.now() + this.getChunkDurationMs(this.chunkIndex);
            this.scheduleNextTick(this.getChunkDurationMs(this.chunkIndex));
        }
        this.emit();
    }

    public adjustWpm(delta: number): void {
        this.setWpm(this.wpm + delta);
    }

    public setChunkSize(chunkSize: number): void {
        const next = clampChunkSize(chunkSize);
        if (next === this.chunkSize) {
            return;
        }
        const currentTokenIdx = this.getCurrentTokenIndex();
        this.chunkSize = next;
        this.rebuildChunks(currentTokenIdx);
        this.emit();
    }

    public setPunctuationDelay(enabled: boolean): void {
        if (enabled === this.punctuationDelay) {
            return;
        }
        this.punctuationDelay = enabled;
        this.emit();
    }

    public play(): void {
        if (this.isPlaying || this.chunks.length === 0) {
            return;
        }
        if (this.chunkIndex >= this.chunks.length - 1 && this.chunks.length > 1) {
            // Allow restarting cleanly if user hit play at the very end.
            this.chunkIndex = 0;
        }
        this.isPlaying = true;
        const duration = this.getChunkDurationMs(this.chunkIndex);
        this.expectedNextAt = this.timer.now() + duration;
        this.scheduleNextTick(duration);
        this.emit();
    }

    public pause(): void {
        if (this.timerHandle !== undefined) {
            this.timer.clearTimeout(this.timerHandle);
            this.timerHandle = undefined;
        }
        if (this.isPlaying) {
            this.isPlaying = false;
            this.emit();
        }
    }

    public togglePlay(): void {
        if (this.isPlaying) {
            this.pause();
        } else {
            this.play();
        }
    }

    public seekTo(tokenIndex: number): void {
        if (this.chunks.length === 0) {
            this.chunkIndex = 0;
            this.emit();
            return;
        }
        const clampedTokenIdx = Math.min(this.tokens.length - 1, Math.max(0, Math.round(tokenIndex)));
        this.chunkIndex = this.findChunkIndexForToken(clampedTokenIdx);
        if (this.isPlaying) {
            const duration = this.getChunkDurationMs(this.chunkIndex);
            this.expectedNextAt = this.timer.now() + duration;
            this.scheduleNextTick(duration);
        }
        this.emit();
    }

    public seekSentence(direction: -1 | 1): void {
        if (this.tokens.length === 0) {
            return;
        }
        const targetToken = findSentenceStart(this.tokens, this.getCurrentTokenIndex(), direction);
        this.seekTo(targetToken);
    }

    public getSnapshot(): RsvpEngineSnapshot {
        const tokenIndex = this.getCurrentTokenIndex();
        return {
            isPlaying: this.isPlaying,
            wpm: this.wpm,
            chunkSize: this.chunkSize,
            punctuationDelay: this.punctuationDelay,
            tokenIndex,
            totalTokens: this.tokens.length,
            chunkIndex: this.chunkIndex,
            totalChunks: this.chunks.length,
            currentChunk: this.chunks[this.chunkIndex],
            remainingMs: estimateRemainingMs(
                this.tokens,
                tokenIndex,
                this.wpm,
                this.punctuationDelay,
            ),
        };
    }

    public getChunkDurationMs(chunkIndex: number): number {
        const chunk = this.chunks[chunkIndex];
        const baseMs = 60000 / this.wpm;
        if (!chunk) {
            return Math.round(baseMs);
        }
        if (!this.punctuationDelay) {
            return Math.round(baseMs * chunk.tokens.length);
        }
        return Math.max(10, Math.round(baseMs * chunk.delayMultiplier));
    }

    public destroy(): void {
        if (this.timerHandle !== undefined) {
            this.timer.clearTimeout(this.timerHandle);
            this.timerHandle = undefined;
        }
        this.isPlaying = false;
    }

    private getCurrentTokenIndex(): number {
        return this.chunks[this.chunkIndex]?.startTokenIndex ?? 0;
    }

    private rebuildChunks(targetTokenIndex: number): void {
        this.chunks = groupIntoChunks(this.tokens, this.chunkSize);
        if (this.chunks.length === 0) {
            this.chunkIndex = 0;
            return;
        }
        const clamped = Math.min(this.tokens.length - 1, Math.max(0, targetTokenIndex));
        this.chunkIndex = this.findChunkIndexForToken(clamped);
    }

    private findChunkIndexForToken(tokenIndex: number): number {
        const found = this.chunks.findIndex(
            (c) => tokenIndex >= c.startTokenIndex && tokenIndex <= c.endTokenIndex,
        );
        return found === -1 ? 0 : found;
    }

    private scheduleNextTick(delayMs: number): void {
        if (this.timerHandle !== undefined) {
            this.timer.clearTimeout(this.timerHandle);
        }
        this.timerHandle = this.timer.setTimeout(() => {
            this.timerHandle = undefined;
            this.advance();
        }, Math.max(10, delayMs));
    }

    private advance(): void {
        if (!this.isPlaying) {
            return;
        }
        if (this.chunkIndex >= this.chunks.length - 1) {
            this.isPlaying = false;
            this.emit();
            this.onChapterEnd?.();
            return;
        }
        this.chunkIndex += 1;
        const now = this.timer.now();
        const drift = now - this.expectedNextAt;
        const nextInterval = this.getChunkDurationMs(this.chunkIndex);
        this.expectedNextAt += nextInterval;
        // Clamp negative drift compensation so ticks stay smooth and never burst.
        const adjustedDelay = Math.max(10, nextInterval - Math.max(0, drift));
        this.scheduleNextTick(adjustedDelay);
        this.emit();
    }

    private emit(): void {
        this.onTick?.(this.getSnapshot());
    }
}
