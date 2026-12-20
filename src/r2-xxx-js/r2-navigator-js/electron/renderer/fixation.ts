// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

import type {
    IEventPayload_R2_EVENT_FIXATION_READING,
    IEventPayload_R2_EVENT_RSVP_CHAPTER_TEXT,
    IEventPayload_R2_EVENT_RSVP_EXTRACT_CHAPTER,
    IEventPayload_R2_EVENT_RSVP_NAVIGATE_TO_SELECTOR,
} from "../common/events";
import {
    R2_EVENT_FIXATION_READING,
    R2_EVENT_RSVP_CHAPTER_TEXT,
    R2_EVENT_RSVP_EXTRACT_CHAPTER,
    R2_EVENT_RSVP_NAVIGATE_TO_SELECTOR,
} from "../common/events";
import { getCurrentReadingLocation } from "./location";
import type { IReadiumElectronWebview, ReadiumElectronBrowserWindow } from "./webview/state";

const win = global.window as ReadiumElectronBrowserWindow;

let _rsvpChapterTextListener: ((payload: IEventPayload_R2_EVENT_RSVP_CHAPTER_TEXT) => void) | undefined;

export function setFixationReading(opts: IEventPayload_R2_EVENT_FIXATION_READING): void {
    if (!win.READIUM2) {
        return;
    }
    win.READIUM2.fixationReading = opts.doEnable;
    win.READIUM2.fixationStrength = opts.strength;
    win.READIUM2.fixationSaccade = opts.saccade;
    win.READIUM2.fixationOpacity = opts.opacity;

    const activeWebViews = win.READIUM2.getActiveWebViews();
    for (const activeWebView of activeWebViews) {
        if (activeWebView.READIUM2?.DOMisReady && !activeWebView.READIUM2.isFixedLayout) {
            activeWebView
                .send(R2_EVENT_FIXATION_READING, opts)
                .then((_v) => { /* noop */ })
                .catch((_err) => { /* noop */ });
        }
    }
}

export function rsvpChapterTextListen(
    listener: ((payload: IEventPayload_R2_EVENT_RSVP_CHAPTER_TEXT) => void) | undefined,
): void {
    _rsvpChapterTextListener = listener;
}

export function rsvpHandleIpcMessage(
    eventChannel: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    eventArgs: any[],
    eventCurrentTarget: IReadiumElectronWebview,
): boolean {
    if (eventChannel === R2_EVENT_RSVP_CHAPTER_TEXT) {
        const payload = eventArgs[0] as IEventPayload_R2_EVENT_RSVP_CHAPTER_TEXT;
        if (_rsvpChapterTextListener) {
            const href = payload.href || eventCurrentTarget.READIUM2.link?.Href || "";
            _rsvpChapterTextListener({
                ...payload,
                href,
            });
        }
        return true;
    }
    return false;
}

export function requestRsvpChapterText(): boolean {
    if (!win.READIUM2) {
        return false;
    }
    const loc = getCurrentReadingLocation();
    let activeWebView = win.READIUM2.getActiveWebViews().find((webview) => {
        return !!(loc && loc.locator.href && loc.locator.href === webview.READIUM2.link?.Href);
    });
    if (!activeWebView) {
        activeWebView = win.READIUM2.getFirstWebView();
    }
    if (!activeWebView || !activeWebView.READIUM2?.DOMisReady || activeWebView.READIUM2.isFixedLayout) {
        return false;
    }
    const payload: IEventPayload_R2_EVENT_RSVP_EXTRACT_CHAPTER = {
        startElement: loc?.locator?.locations?.cssSelector,
    };
    activeWebView
        .send(R2_EVENT_RSVP_EXTRACT_CHAPTER, payload)
        .then((_v) => { /* noop */ })
        .catch((_err) => { /* noop */ });
    return true;
}

export function navigateRsvpToSelector(cssSelector: string): void {
    if (!win.READIUM2 || !cssSelector) {
        return;
    }
    const loc = getCurrentReadingLocation();
    let activeWebView = win.READIUM2.getActiveWebViews().find((webview) => {
        return !!(loc && loc.locator.href && loc.locator.href === webview.READIUM2.link?.Href);
    });
    if (!activeWebView) {
        activeWebView = win.READIUM2.getFirstWebView();
    }
    if (!activeWebView || !activeWebView.READIUM2?.DOMisReady || activeWebView.READIUM2.isFixedLayout) {
        return;
    }
    const payload: IEventPayload_R2_EVENT_RSVP_NAVIGATE_TO_SELECTOR = {
        cssSelector,
    };
    activeWebView
        .send(R2_EVENT_RSVP_NAVIGATE_TO_SELECTOR, payload)
        .then((_v) => { /* noop */ })
        .catch((_err) => { /* noop */ });
}
