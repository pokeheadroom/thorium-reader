// ==LICENSE-BEGIN==
// Copyright 2017 European Digital Reading Lab. All rights reserved.
// Licensed to the Readium Foundation under one or more contributor license agreements.
// Use of this source code is governed by a BSD-style license
// that can be found in the LICENSE file exposed on Github (readium) in the project repository.
// ==LICENSE-END==

import * as stylesGlobal from "readium-desktop/renderer/assets/styles/global.scss";
import * as stylesReader from "readium-desktop/renderer/assets/styles/reader-app.scss";
import * as stylesSettings from "readium-desktop/renderer/assets/styles/components/settings.scss";
import * as React from "react";

import * as CheckIcon from "readium-desktop/renderer/assets/icons/singlecheck-icon.svg";
import { RSVP_MAX_WPM, RSVP_MIN_WPM, RSVP_WPM_STEP } from "readium-desktop/common/reading/rsvpEngine";
import SVG from "readium-desktop/renderer/common/components/SVG";
import { useReaderConfigAll, useSaveReaderConfig } from "readium-desktop/renderer/common/hooks/useReaderConfig";
import { useTranslator } from "readium-desktop/renderer/common/hooks/useTranslator";

interface ICheckboxRowProps {
    id: string;
    label: string;
    checked: boolean;
    onToggle: () => void;
}

const CheckboxRow: React.FC<ICheckboxRowProps> = ({ id, label, checked, onToggle }) => (
    <div className={stylesReader.display_checkbox_section}>
        <input
            id={id}
            type="checkbox"
            name={id}
            checked={checked}
            onChange={onToggle}
            className={stylesGlobal.checkbox_custom_input}
        />
        <label
            htmlFor={id}
            style={{ margin: "0 5px", height: "unset" }}
            className={stylesGlobal.checkbox_custom_label}
        >
            <div
                tabIndex={0}
                role="checkbox"
                aria-checked={checked}
                aria-label={label}
                onKeyDown={(e) => {
                    if (e.key === " ") {
                        e.preventDefault();
                    }
                }}
                onKeyUp={(e) => {
                    if (e.key === " ") {
                        e.preventDefault();
                        onToggle();
                    }
                }}
                className={stylesGlobal.checkbox_custom}
                style={{
                    border: checked ? "2px solid transparent" : "2px solid var(--color-text-primary)",
                    backgroundColor: checked ? "var(--color-brand-primary)" : "transparent",
                }}
            >
                {checked ? <SVG ariaHidden svg={CheckIcon} /> : <></>}
            </div>
            <span aria-hidden>{label}</span>
        </label>
    </div>
);

export const ReadingAssistanceSettings: React.FC<{ dockedMode: boolean }> = ({ dockedMode }) => {
    const [__] = useTranslator();
    const save = useSaveReaderConfig();
    const {
        fixationReading = false,
        fixationStrength = 3,
        fixationSaccade = 1,
        fixationOpacity = 1.0,
        rsvpWpm = 300,
        rsvpChunkSize = 1,
        rsvpOrpHighlight = true,
        rsvpPunctuationDelay = true,
    } = useReaderConfigAll();

    const padding = dockedMode ? "10px 20px 10px 0px" : "10px 20px";

    return (
        <section
            className={stylesSettings.settings_display_section}
            style={{ padding }}
            aria-labelledby="reader-settings-reading-assistance"
        >
            <h3 id="reader-settings-reading-assistance">
                {__("reader.settings.readingAssistance.title")}
            </h3>

            <CheckboxRow
                id="fixationReadingCheckBox"
                label={__("reader.settings.readingAssistance.fixation.enable")}
                checked={fixationReading}
                onToggle={() => save({ fixationReading: !fixationReading })}
            />

            {fixationReading && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px", margin: "8px 0 12px" }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span>
                            {__("reader.settings.readingAssistance.fixation.strength")}: {fixationStrength}
                        </span>
                        <input
                            type="range"
                            min={1}
                            max={5}
                            step={1}
                            value={fixationStrength}
                            aria-label={__("reader.settings.readingAssistance.fixation.strength")}
                            onChange={(e) => save({ fixationStrength: parseInt(e.target.value, 10) })}
                        />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span>
                            {__("reader.settings.readingAssistance.fixation.saccade")}: {fixationSaccade}
                        </span>
                        <input
                            type="range"
                            min={1}
                            max={3}
                            step={1}
                            value={fixationSaccade}
                            aria-label={__("reader.settings.readingAssistance.fixation.saccade")}
                            onChange={(e) => save({ fixationSaccade: parseInt(e.target.value, 10) })}
                        />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span>
                            {__("reader.settings.readingAssistance.fixation.opacity")}: {Math.round(fixationOpacity * 100)}%
                        </span>
                        <input
                            type="range"
                            min={60}
                            max={100}
                            step={5}
                            value={Math.round(fixationOpacity * 100)}
                            aria-label={__("reader.settings.readingAssistance.fixation.opacity")}
                            onChange={(e) => save({ fixationOpacity: parseInt(e.target.value, 10) / 100 })}
                        />
                    </label>
                </div>
            )}

            <h4 style={{ marginTop: "12px", marginBottom: "8px" }}>
                {__("reader.settings.readingAssistance.rsvp.title")}
            </h4>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span>
                        {__("reader.settings.readingAssistance.rsvp.wpm")}:{" "}
                        {__("reader.settings.readingAssistance.rsvp.wpmValue", { wpm: rsvpWpm })}
                    </span>
                    <input
                        type="range"
                        min={RSVP_MIN_WPM}
                        max={RSVP_MAX_WPM}
                        step={RSVP_WPM_STEP}
                        value={rsvpWpm}
                        aria-label={__("reader.settings.readingAssistance.rsvp.wpm")}
                        onChange={(e) => save({ rsvpWpm: parseInt(e.target.value, 10) })}
                    />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span>
                        {__("reader.settings.readingAssistance.rsvp.chunkSize")}: {rsvpChunkSize}
                    </span>
                    <input
                        type="range"
                        min={1}
                        max={3}
                        step={1}
                        value={rsvpChunkSize}
                        aria-label={__("reader.settings.readingAssistance.rsvp.chunkSize")}
                        onChange={(e) => save({ rsvpChunkSize: parseInt(e.target.value, 10) })}
                    />
                </label>

                <CheckboxRow
                    id="rsvpOrpHighlightCheckBox"
                    label={__("reader.settings.readingAssistance.rsvp.orpHighlight")}
                    checked={rsvpOrpHighlight}
                    onToggle={() => save({ rsvpOrpHighlight: !rsvpOrpHighlight })}
                />

                <CheckboxRow
                    id="rsvpPunctuationDelayCheckBox"
                    label={__("reader.settings.readingAssistance.rsvp.punctuationDelay")}
                    checked={rsvpPunctuationDelay}
                    onToggle={() => save({ rsvpPunctuationDelay: !rsvpPunctuationDelay })}
                />
            </div>
        </section>
    );
};
