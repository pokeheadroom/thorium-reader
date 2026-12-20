// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

import * as styles from "readium-desktop/renderer/assets/styles/components/rsvpOverlay.scss";
import * as React from "react";
import classNames from "classnames";

import * as CloseIcon from "readium-desktop/renderer/assets/icons/close-icon.svg";
import * as MinusIcon from "readium-desktop/renderer/assets/icons/Minus-Bold.svg";
import * as NextIcon from "readium-desktop/renderer/assets/icons/audio-next-icon.svg";
import * as PauseIcon from "readium-desktop/renderer/assets/icons/audio-pause-icon.svg";
import * as PlayIcon from "readium-desktop/renderer/assets/icons/audio-play-icon.svg";
import * as PlusIcon from "readium-desktop/renderer/assets/icons/Plus-bold.svg";
import * as PreviousIcon from "readium-desktop/renderer/assets/icons/audio-previous-icon.svg";
import type { ReaderConfig, TTheme } from "readium-desktop/common/models/reader";
import {
    clampChunkSize,
    clampWpm,
    RSVP_MAX_WPM,
    RSVP_MIN_WPM,
    RSVP_WPM_STEP,
    RsvpEngine,
} from "readium-desktop/common/reading/rsvpEngine";
import type { RsvpEngineSnapshot } from "readium-desktop/common/reading/rsvpEngine";
import {
    findTokenIndexForParagraph,
    formatRemainingDuration,
    splitWordForOrp,
    tokenizeBlocks,
} from "readium-desktop/common/reading/rsvpTokenizer";
import type { RsvpBlock } from "readium-desktop/common/reading/rsvpTokenizer";
import SVG from "readium-desktop/renderer/common/components/SVG";
import { useTranslator } from "readium-desktop/renderer/common/hooks/useTranslator";

export interface IRsvpOverlayProps {
    isOpen: boolean;
    isLoading: boolean;
    blocks: RsvpBlock[];
    startParagraphIndex: number;
    chapterKey: string;
    theme: TTheme;
    wpm: number;
    chunkSize: number;
    orpHighlight: boolean;
    punctuationDelay: boolean;
    onUpdateConfig: (partial: Partial<ReaderConfig>) => void;
    onClose: (syncCssSelector?: string) => void;
    onChapterEnd?: () => void;
}

export const RsvpOverlay: React.FC<IRsvpOverlayProps> = ({
    isOpen,
    isLoading,
    blocks,
    startParagraphIndex,
    chapterKey,
    theme,
    wpm,
    chunkSize,
    orpHighlight,
    punctuationDelay,
    onUpdateConfig,
    onClose,
    onChapterEnd,
}) => {
    const [__] = useTranslator();
    const [syncOnClose, setSyncOnClose] = React.useState(true);
    const [snapshot, setSnapshot] = React.useState<RsvpEngineSnapshot>({
        isPlaying: false,
        wpm: clampWpm(wpm),
        chunkSize: clampChunkSize(chunkSize),
        punctuationDelay,
        tokenIndex: 0,
        totalTokens: 0,
        chunkIndex: 0,
        totalChunks: 0,
        currentChunk: undefined,
        remainingMs: 0,
    });

    const overlayRef = React.useRef<HTMLDivElement | null>(null);
    const previousFocusRef = React.useRef<HTMLElement | null>(null);
    const engineRef = React.useRef<RsvpEngine | null>(null);
    const onChapterEndRef = React.useRef(onChapterEnd);
    const syncOnCloseRef = React.useRef(syncOnClose);
    const onCloseRef = React.useRef(onClose);
    const onUpdateConfigRef = React.useRef(onUpdateConfig);

    const initialOptionsRef = React.useRef({ wpm, chunkSize, punctuationDelay });

    onChapterEndRef.current = onChapterEnd;
    syncOnCloseRef.current = syncOnClose;
    onCloseRef.current = onClose;
    onUpdateConfigRef.current = onUpdateConfig;

    const tokens = React.useMemo(
        () => tokenizeBlocks(blocks, punctuationDelay),
        [blocks, punctuationDelay],
    );

    // Initialize engine once while overlay is mounted.
    React.useEffect(() => {
        const engine = new RsvpEngine({
            wpm: initialOptionsRef.current.wpm,
            chunkSize: initialOptionsRef.current.chunkSize,
            punctuationDelay: initialOptionsRef.current.punctuationDelay,
            onTick: (next) => setSnapshot(next),
            onChapterEnd: () => onChapterEndRef.current?.(),
        });
        engineRef.current = engine;
        setSnapshot(engine.getSnapshot());
        return () => {
            engine.destroy();
            engineRef.current = null;
        };
    }, []);

    // Load chapter tokens into engine whenever chapter or blocks change.
    React.useEffect(() => {
        const engine = engineRef.current;
        if (!engine) {
            return;
        }
        const initialTokenIdx = findTokenIndexForParagraph(tokens, startParagraphIndex);
        engine.setTokens(tokens, initialTokenIdx);
    }, [chapterKey, tokens, startParagraphIndex]);

    React.useEffect(() => {
        engineRef.current?.setWpm(wpm);
    }, [wpm]);

    React.useEffect(() => {
        engineRef.current?.setChunkSize(chunkSize);
    }, [chunkSize]);

    React.useEffect(() => {
        engineRef.current?.setPunctuationDelay(punctuationDelay);
    }, [punctuationDelay]);

    // Manage focus restoration on open/close.
    React.useEffect(() => {
        if (!isOpen) {
            return undefined;
        }
        previousFocusRef.current = document.activeElement as HTMLElement | null;
        overlayRef.current?.focus();
        return () => {
            previousFocusRef.current?.focus?.();
        };
    }, [isOpen]);

    const handleClose = React.useCallback(() => {
        const engine = engineRef.current;
        engine?.pause();
        const selector = syncOnCloseRef.current
            ? engine?.getSnapshot().currentChunk?.cssSelector
            : undefined;
        onCloseRef.current(selector);
    }, []);

    const handleWpmChange = React.useCallback((nextWpm: number) => {
        const clamped = clampWpm(nextWpm);
        engineRef.current?.setWpm(clamped);
        onUpdateConfigRef.current({ rsvpWpm: clamped });
    }, []);

    const handleChunkSizeChange = React.useCallback((nextSize: number) => {
        const clamped = clampChunkSize(nextSize);
        engineRef.current?.setChunkSize(clamped);
        onUpdateConfigRef.current({ rsvpChunkSize: clamped });
    }, []);

    // Capture keyboard input strictly inside the overlay so nothing leaks to the webview.
    React.useEffect(() => {
        if (!isOpen) {
            return undefined;
        }
        const onKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const isFormInput =
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "SELECT" ||
                    target.tagName === "TEXTAREA");

            switch (e.key) {
                case " ":
                    if (isFormInput && target.getAttribute("type") === "checkbox") {
                        return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    engineRef.current?.togglePlay();
                    break;
                case "ArrowLeft":
                    if (isFormInput && target.getAttribute("type") === "range") {
                        e.stopPropagation();
                        return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    engineRef.current?.seekSentence(-1);
                    break;
                case "ArrowRight":
                    if (isFormInput && target.getAttribute("type") === "range") {
                        e.stopPropagation();
                        return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    engineRef.current?.seekSentence(1);
                    break;
                case "ArrowUp":
                    e.preventDefault();
                    e.stopPropagation();
                    handleWpmChange((engineRef.current?.getSnapshot().wpm ?? 300) + RSVP_WPM_STEP);
                    break;
                case "ArrowDown":
                    e.preventDefault();
                    e.stopPropagation();
                    handleWpmChange((engineRef.current?.getSnapshot().wpm ?? 300) - RSVP_WPM_STEP);
                    break;
                case "Escape":
                    e.preventDefault();
                    e.stopPropagation();
                    handleClose();
                    break;
                default:
                    // Prevent arrow/page/space shortcuts from bleeding through to the reader.
                    if (
                        e.key === "PageUp" ||
                        e.key === "PageDown" ||
                        e.key === "Home" ||
                        e.key === "End"
                    ) {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                    break;
            }
        };
        const onKeyUp = (e: KeyboardEvent) => {
            if (
                e.key === " " ||
                e.key === "ArrowLeft" ||
                e.key === "ArrowRight" ||
                e.key === "ArrowUp" ||
                e.key === "ArrowDown" ||
                e.key === "Escape" ||
                e.key === "PageUp" ||
                e.key === "PageDown"
            ) {
                e.stopPropagation();
            }
        };
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("keyup", onKeyUp, true);
        };
    }, [isOpen, handleClose, handleWpmChange]);

    if (!isOpen) {
        return null;
    }

    const currentText = snapshot.currentChunk?.text ?? "";
    const { beforePivot, pivot, afterPivot } = splitWordForOrp(currentText);
    const remainingLabel = formatRemainingDuration(snapshot.remainingMs);
    const displayedWordNumber = snapshot.totalTokens > 0 ? snapshot.tokenIndex + 1 : 0;

    return (
        <div
            ref={overlayRef}
            className={styles.rsvp_overlay}
            data-rsvp-theme={theme || "neutral"}
            role="dialog"
            aria-modal="true"
            aria-label={__("reader.settings.readingAssistance.rsvp.title")}
            tabIndex={-1}
        >
            <header className={styles.rsvp_header}>
                <h2 className={styles.rsvp_title}>
                    {__("reader.settings.readingAssistance.rsvp.title")}
                </h2>
                <div className={styles.rsvp_meta}>
                    <span>
                        {__("reader.settings.readingAssistance.rsvp.progress", {
                            current: displayedWordNumber,
                            total: snapshot.totalTokens,
                        })}
                    </span>
                    <span>
                        {__("reader.settings.readingAssistance.rsvp.estimatedRemaining", {
                            time: remainingLabel,
                        })}
                    </span>
                    <button
                        type="button"
                        className={styles.rsvp_icon_button}
                        onClick={handleClose}
                        aria-label={__("reader.settings.readingAssistance.rsvp.close")}
                    >
                        <SVG ariaHidden svg={CloseIcon} />
                    </button>
                </div>
            </header>

            <main className={styles.rsvp_stage}>
                <div className={styles.rsvp_reticle} aria-live="off">
                    <span className={styles.rsvp_tick_top} aria-hidden="true" />
                    {isLoading ? (
                        <p className={styles.rsvp_status_message}>
                            {__("reader.settings.readingAssistance.rsvp.loading")}
                        </p>
                    ) : snapshot.totalTokens === 0 ? (
                        <p className={styles.rsvp_status_message}>
                            {__("reader.settings.readingAssistance.rsvp.empty")}
                        </p>
                    ) : (
                        <div className={styles.rsvp_word_grid}>
                            <span className={styles.rsvp_word_before}>{beforePivot}</span>
                            <span
                                className={classNames(
                                    styles.rsvp_word_pivot,
                                    orpHighlight ? styles.rsvp_word_pivot_accent : undefined,
                                )}
                            >
                                {pivot}
                            </span>
                            <span className={styles.rsvp_word_after}>{afterPivot}</span>
                        </div>
                    )}
                    <span className={styles.rsvp_tick_bottom} aria-hidden="true" />
                </div>
            </main>

            <footer className={styles.rsvp_controls}>
                <div className={styles.rsvp_scrub_row}>
                    <input
                        type="range"
                        min={0}
                        max={Math.max(0, snapshot.totalTokens - 1)}
                        value={Math.min(snapshot.tokenIndex, Math.max(0, snapshot.totalTokens - 1))}
                        disabled={snapshot.totalTokens === 0}
                        aria-label={__("reader.settings.readingAssistance.rsvp.progress", {
                            current: displayedWordNumber,
                            total: snapshot.totalTokens,
                        })}
                        onChange={(e) => engineRef.current?.seekTo(parseInt(e.target.value, 10))}
                    />
                </div>

                <div className={styles.rsvp_actions_row}>
                    <div className={styles.rsvp_transport}>
                        <button
                            type="button"
                            className={styles.rsvp_icon_button}
                            disabled={snapshot.totalTokens === 0}
                            onClick={() => engineRef.current?.seekSentence(-1)}
                            aria-label={__("reader.settings.readingAssistance.rsvp.prevSentence")}
                        >
                            <SVG ariaHidden svg={PreviousIcon} />
                        </button>
                        <button
                            type="button"
                            className={classNames(styles.rsvp_icon_button, styles.rsvp_play_button)}
                            disabled={snapshot.totalTokens === 0}
                            onClick={() => engineRef.current?.togglePlay()}
                            aria-label={
                                snapshot.isPlaying
                                    ? __("reader.settings.readingAssistance.rsvp.pause")
                                    : __("reader.settings.readingAssistance.rsvp.play")
                            }
                        >
                            <SVG ariaHidden svg={snapshot.isPlaying ? PauseIcon : PlayIcon} />
                            <span>
                                {snapshot.isPlaying
                                    ? __("reader.settings.readingAssistance.rsvp.pause")
                                    : __("reader.settings.readingAssistance.rsvp.play")}
                            </span>
                        </button>
                        <button
                            type="button"
                            className={styles.rsvp_icon_button}
                            disabled={snapshot.totalTokens === 0}
                            onClick={() => engineRef.current?.seekSentence(1)}
                            aria-label={__("reader.settings.readingAssistance.rsvp.nextSentence")}
                        >
                            <SVG ariaHidden svg={NextIcon} />
                        </button>
                    </div>

                    <div className={styles.rsvp_options}>
                        <div className={styles.rsvp_option_group}>
                            <button
                                type="button"
                                className={styles.rsvp_icon_button}
                                disabled={snapshot.wpm <= RSVP_MIN_WPM}
                                onClick={() => handleWpmChange(snapshot.wpm - RSVP_WPM_STEP)}
                                aria-label={__("reader.settings.readingAssistance.rsvp.speedDown")}
                            >
                                <SVG ariaHidden svg={MinusIcon} />
                            </button>
                            <span className={styles.rsvp_wpm_value}>
                                {__("reader.settings.readingAssistance.rsvp.wpmValue", {
                                    wpm: snapshot.wpm,
                                })}
                            </span>
                            <button
                                type="button"
                                className={styles.rsvp_icon_button}
                                disabled={snapshot.wpm >= RSVP_MAX_WPM}
                                onClick={() => handleWpmChange(snapshot.wpm + RSVP_WPM_STEP)}
                                aria-label={__("reader.settings.readingAssistance.rsvp.speedUp")}
                            >
                                <SVG ariaHidden svg={PlusIcon} />
                            </button>
                        </div>

                        <label className={styles.rsvp_option_group}>
                            <span>{__("reader.settings.readingAssistance.rsvp.chunkSize")}</span>
                            <select
                                value={snapshot.chunkSize}
                                onChange={(e) => handleChunkSizeChange(parseInt(e.target.value, 10))}
                            >
                                <option value={1}>1</option>
                                <option value={2}>2</option>
                                <option value={3}>3</option>
                            </select>
                        </label>

                        <label className={styles.rsvp_checkbox_label}>
                            <input
                                type="checkbox"
                                checked={orpHighlight}
                                onChange={() => onUpdateConfig({ rsvpOrpHighlight: !orpHighlight })}
                            />
                            <span>{__("reader.settings.readingAssistance.rsvp.orpHighlight")}</span>
                        </label>

                        <label className={styles.rsvp_checkbox_label}>
                            <input
                                type="checkbox"
                                checked={punctuationDelay}
                                onChange={() => onUpdateConfig({ rsvpPunctuationDelay: !punctuationDelay })}
                            />
                            <span>{__("reader.settings.readingAssistance.rsvp.punctuationDelay")}</span>
                        </label>

                        <label className={styles.rsvp_checkbox_label}>
                            <input
                                type="checkbox"
                                checked={syncOnClose}
                                onChange={() => setSyncOnClose((prev) => !prev)}
                            />
                            <span>{__("reader.settings.readingAssistance.rsvp.syncOnClose")}</span>
                        </label>
                    </div>
                </div>

                <p className={styles.rsvp_hint}>
                    {__("reader.settings.readingAssistance.rsvp.shortcutsHint")}
                </p>
            </footer>
        </div>
    );
};
