# Changelog

All notable changes to RiffScore will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Repeat signs with a play count and first, second and further endings (also one ending for several passes, "1., 2."). They are drawn in scroll, page and print view, set with the new repeat controls in the toolbar or with `setRepeatSign`, `removeRepeatSign`, `setEnding` and `removeEnding`, accepted in `config.score`, and kept on their music when measures are added or removed or the time signature changes. Playback follows the written order; `getPlaybackState()` and custom controls report which `pass` is sounding. MusicXML and ABC import and export read and write them. Segno, coda and D.C./D.S. are still ignored on import.
- The toolbar adds a measure after the selected one and removes the selected one; without a selection both still act at the end of the score.
- 6/4 in the time signature menu. The chord symbols of a 6/4 score saved by an older version now migrate to the right bar.
- The common-time and cut-time signs: `score.timeSymbol` writes 4/4 as C and 2/2 as cut C. They are chosen in the time signature menu or with `setTimeSignature(sig, { symbol: true })`, accepted in `config.score`, and kept by MusicXML and ABC import and export.
- `interaction.enableMidi`, changeable at run time: with `false` an editor never asks the browser for MIDI access.
- `interaction.enableAudio`, changeable at run time: with `false` one view makes no sound (clicks, entry, arrow keys, MIDI input, playback) and Tone.js is never loaded, for hosts that play the music themselves.
- `api.setEntry({ duration?, dotted?, accidental? })` sets the length and the dot of the next note entered by click, Enter or MIDI, and the accidental of the next clicked one, so a host can bring its own toolbar; the score and the selection stay as they are.
- `chord.editable: false` draws the chord symbols without letting clicks or keys edit them in that view, for a host that owns the chord names; the API and `loadScore` still change them.
- `ui.screenReader` replaces the name and the instructions that a screen reader speaks for the canvas, and can leave out the instructions and the announcement of the selected note, for hosts with another language or their own controls.
- `api.replaceMeasures()` puts externally prepared measures into one staff as a single undoable step, validated and all-or-nothing; `api.getRevision()` lets a caller have it refused when the score changed in the meantime. Adds the `measure-replacement` extension capability.
- View-only `annotations` for short notehead labels and ordered, staff-scoped text rows, with synchronized horizontal spacing and content-aware scroll/page/print layout.
- Headless written-pitch/key queries and the `score-annotations` extension capability.
- Opt-in `autoScroll` for viewport resolvers, following canonical engraving coordinates with the resolved origin and scale.
- Instance-local `apiRef`, frozen scroll geometry, and a pure `resolveViewport` presentation callback.
- `renderOverlay.geometry`, exported `ClefGlyph`/`MusicGlyph`, and a stable note-group styling hook.
- `ui.showScore` for controls-only compositions; reactive playback state and availability in custom controls.
- Headless `riffscore/extensions` contract/capability checks; the React package entry preserves its Next.js client boundary.

### Fixed
- Footer zoom retains the visible horizontal scrollport; auto-scroll also follows chord selections.
- Controls-only instances no longer consume another editor's keyboard shortcuts.
- Custom controls can seek and play in one synchronous action without resuming from stale React state.
- `config.score.chordTrack` is kept in the initial score instead of being dropped, and a score loaded before the editor mounts (e.g. `loadScore` from an `apiRef` callback) is drawn without waiting for another edit.
- The toolbar's tempo note no longer covers part of the Redo button when the toolbar wraps on narrow screens.
- The toolbar's Play, tempo and instrument controls wrap on the narrowest phones instead of pushing the instrument selector past the toolbar's edge.
- `addNote` and `addRest` refuse a note value they do not know with `INVALID_DURATION` instead of storing it, which left a score that could not be exported. They now share `setDuration`'s vocabulary, which gains `sixtyfourth` and the shorthand `64n`, `8th`, `16th`, `32nd` and `64th`. `updateEvent({ duration })` goes through the same check.
- A note or rest entered across a barline keeps its full length when what is left for the next bar is not a single note value (a whole note entered three eighths before the barline lost an eighth); the remainder is written as tied notes. A value that cannot be split there (a dotted sixty-fourth one sixty-fourth before the barline) is refused before anything changes, cursor included.
- `loadScore`, JSON import, `config.score` and `ScoreProvider initialScore` refuse a score the editor cannot draw or export (a staff without measures, a measure without events, an event with an unknown duration, a broken tuplet, a meter with no `/`, a layout naming a page size that does not exist, a key or chord symbol such as `constructor`) with a reason that names the place, and leave the current score, selection and history untouched. Before, such a score replaced the live one and then threw. As `config.score`, what is sound is kept field by field: a bad title does not cost the score its meter. ABC and MusicXML import check the score the parser built in the same way (`M:999999999/1` is refused instead of exhausting memory on export; an ABC tuplet in the time of no notes, `(3:0:3`, is ignored with a warning). A pitch that names no note still loads and is reported as a validation warning.
- A score whose `layout` leaves fields out (`{ viewMode: 'page' }`) opens in page view instead of throwing, through `loadScore` and `import` alike: the missing fields stay as the editor has them. Page view draws a score whose staves differ in length, and Escape no longer throws on a note in a bar only a lower staff has.
- `updateEvent` refuses props that would leave an event without notes, with a half-described tuplet or with a pitch that is not a string (`INVALID_EVENT`).
- `addNote`, `replaceMeasures` and score validation no longer take a pitch without an octave (`"C"`, `"Bb"`) for a note: it was accepted, then left out of playback and exported at a made-up octave.
- `importScoreText` returns a failure instead of throwing when handed something that is not text.
- ABC and MusicXML export keep chord symbols that sit on a beat only a lower staff starts; they were dropped whenever the top staff held a longer note. MusicXML import now anchors symbols the same way instead of moving them to the top staff's notes. A symbol that still cannot be written (nothing starts on its beat, a later symbol shares its beat, MusicXML cannot name it, or it holds a double quote, which used to break the ABC line) is reported with `EXPORT_WARNINGS`.
- ABC export writes rests for a pickup or unmetered bar that one voice leaves empty, so the voice's later bars and chord symbols stay in their own bars. MusicXML export writes every bar of the longest staff instead of stopping at the top staff's last bar, a pickup the top staff leaves empty lasts as long as the other staves' instead of a whole bar, and a pickup only a lower staff marks is still written as one.
- Export no longer fails on a score whose `metadata` has no title.
- MusicXML and ABC import keep every bar that is shorter than the meter at its length, not only a pickup, and export no longer fills it with rests: a bar cut in two by a repeat sign, or a last bar that gives back the length of the pickup.
- A MusicXML or ABC file that names no tempo no longer comes back from export with an invented one. `score.bpm` is now optional and stays absent, and the toolbar and playback use 120 until `setBpm` sets a tempo.
- Text that is not a chord no longer deletes the chord it was typed over: Enter and a click elsewhere keep the old chord, as Tab did.
- Dragging a note to another pitch is one undo step. It used to leave one for every mouse move, also for moves that did not change the pitch.
- Cmd/Ctrl with `+`, `-` and `0` zooms the page again instead of changing the accidental of the selected notes, and a focused button, link or other control keeps its keys while the pointer rests over a score.
- Audio works on pages whose Content-Security-Policy forbids workers from `blob:` URLs. There a clicked note never stopped and playback stood still.
- Chord symbols stay with their notes when a bar is edited: inserting, deleting, shortening or overwriting a note, or making or removing a tuplet, no longer leaves the chords over the wrong notes, and undo restores both.
- A chord symbol can stand inside a held note or rest. `addChord` accepts it, and MusicXML import and export keep it in place with `<offset>` instead of moving or dropping it. Two different symbols on one beat in a MusicXML file are reported.
- Chord names are no longer changed in silence: `G7b9`, `C7sus4`, `Cmaj9` and other altered, suspended and added tones are kept, heard, shown in every notation and written to MusicXML. `C7M`, `Bº`, `Bm7(b5)`, `G7(9)`, `C7(4)`, `E7(#5)` and similar spellings are understood. A name that cannot be held is refused with `CHORD_INVALID_QUALITY`, or reported on import. The text a MusicXML file gives a chord (`<kind text>`) is kept and written back.
- Chord symbols stay with their notes in a new time signature. Those whose old place held no note were dropped, and the others stood over other music.
- A click on the stem, flag, accidental or dot of a note no longer leaves the note hanging on the mouse, where the next move (or the next tap on a touch screen) changed its pitch.
- A long press on the score in Safari on an iPad or iPhone selects the note instead of opening the menu for text.
- A note without room in the last bar opens a new one only at the end of the score, and only if a bar can hold it. A note clicked in between two notes went into a new bar although its ghost was crossed out, and one longer than a whole bar (a whole note in 3/4) left an empty bar behind; its ghost under the mouse is now crossed out too.
- A click on a chord symbol that chord recognition owns, or on the lower edge of any symbol in a large `chord.display.font`, no longer enters a high note in the bar below it.
- Enter on a selected chord symbol always opens its input; after the pointer had come onto the score or left it, the key could enter the note at the entry cursor, or do nothing, instead.
- A short last note leaves room for the next one: once a bar was as wide as its music, no click between a sixteenth or shorter value and the barline entered anything, so a run of sixteenths could not be entered with the mouse, nor a new bar started after one. The barline itself no longer takes the click either.
- Playback past the right edge scrolls like a page turn, so the notes to come are in view; the sounding note used to stay at the edge.


## [1.0.0-alpha.18] - 2026-09-18

### Added
- Unmetered notation (`timeSignature: 'none'`, ABC `M:none`) with content-based timing, synchronized staves, and import/export support.
- Opt-in exact-set chord recognition with optional inversion labels, plus standalone recognition functions.
- Per-editor visibility controls, viewport sizing, scoped theme overrides, ordinary engraving preferences, custom reactive controls, and externally driven playback cursors.
- Independent insertion, duration-change, and deletion permissions, with runtime API overrides that preserve the score and history.
- Optional beam-centered tuplet labels when a complete tuplet shares one beam.
- `RiffScoreSession` for shared documents/history, measure windows and rendering-only clef overrides.
- Anchored SVG overlays with explicit bounds, a glyph-adapter/fallback/metrics contract, and the browser-independent `riffscore/theory` entry point.
- `seek`, `getPlaybackState`, and working `on('playback')` subscriptions shared with toolbar and custom controls.

### Fixed
- API navigation preserves staff/clef/meter/entry context; synchronous exports include immediately preceding edits.
- Collision-aware accidental spacing and low-note clearance; rendered geometry remains aligned with pointer/selection coordinates.
- Chord visibility consistently hides the input region and keyboard entry paths without removing musical chord data.
- Playback cancellation prevents late starts; chord accompaniment completes correctly for chord-only and trailing-rest passages. API/UI/custom-control playback shares per-view state, instrument, and practice tempo; musical-position timing preserves leading rests. Idle views cannot cancel another view’s transport.
- Permission guards evaluate the final recognized score once; subscriber failures do not invalidate committed edits or prevent other subscribers from receiving them.
- Grand-staff reduction supports alto/tenor clefs with typed, undoable staff preservation.
- Empty unmetered bars no longer emit zero-length MusicXML rests; zero-length measure boundaries retain valid playback positions.
- MIDI initialization cleans up safely on unmount and respects disabled interaction; focused editors retain keyboard ownership.
- Accessible canvas names/instructions and live selection announcements, keyboard-scrollable read-only views, dialog focus return/containment, built-in theme contrast, reduced motion, and print viewport reset.
- React 18 server rendering preserves raw static font-loading CSS for correct hydration.
- Titles/chord symbols retain high-note clearance; invalid scale falls back safely.
- Guarded multi-step UI actions restore score/history/selection on refusal; retained API handles read current configuration.
- Read-only scores retain native scrolling, and nested partial configuration handles optional objects correctly.
- ConfigMenu is library-owned while retaining its existing export; required footer/chord styles are included in the package stylesheet.

### Scope
- This release adds standalone editor improvements and small public composition contracts. It does not add a general extension registry, independent audio transports, multi-voice notation, or arranging algorithms.
- Recognition is opt-in and replaces the chord track while enabled. Interaction permissions constrain UI actions; host API operations remain available. Legacy `begin`/`commit` transaction semantics are unchanged; atomic rollback is scoped to synchronous permission-guarded UI actions.

## [1.0.0-alpha.17] - 2026-09-16

MusicXML import (#11). Scores exported from MuseScore, Finale, Sibelius, Dorico and the like —
plain `.musicxml` / `.xml` or compressed `.mxl` — can now be brought into the editor, and the
editor's own MusicXML export round-trips back in.

### For musicians
- **Import MusicXML** — File menu → Import (paste, or open a `.musicxml` / `.xml` / `.mxl` file)
  previews the score's title, staves and bars and lists anything it cannot represent before you
  commit; importing is a single undo step. Parts and grand staves, keys and modes, meters, clefs,
  tempo, notes, chords, rests, ties, tuplets, accidentals and courtesy accidentals, pickups and
  chord symbols are all understood. Extra voices, repeats, slurs, dynamics, articulations, text
  and lyrics are skipped with a warning.
- **MusicXML exports carry the tempo** — the score's BPM is written as a metronome mark and a
  `<sound tempo>` so other apps (and a re-import) play it at the right speed. Augmented-seventh,
  minor-major-seventh and power chords now export with their own `<kind>` (they were written as
  plain augmented, minor and major).

### For developers
- `api.import('musicxml', content)` accepts the document text or the bytes (`ArrayBuffer` /
  `Uint8Array`) of a `.musicxml` or `.mxl` file, with the same structured feedback as ABC.
  `config.score.musicxml` seeds a `<RiffScore />` from MusicXML; `importScoreData(bytes)` is the
  bytes-aware sibling of `importScoreText`.
- `src/importers/musicXmlImporter.ts` is a dependency-free partwise/timewise reader, with its own
  small XML parser and a DEFLATE/ZIP decoder for `.mxl` (nothing new is bundled). Shared importer
  helpers (fractions, warnings, quant decomposition, parity padding, pickup inference, clean-up)
  moved to `importUtils.ts`; the pickup rule is now score-wide for ABC too (every staff's first
  bar under-full, flagged on every staff). The MusicXML chord-kind table is shared by the
  exporter and importer (`MUSICXML_CHORD_KINDS`), and both derive clef signs from the clef
  geometry in `utils/clef.ts`. Tested
  by an exporter round trip over every bundled melody and synthetic fixtures, first-principles
  semantics, a MuseScore-style file, zlib as the inflate oracle, and fast-check fuzzing. See
  [docs/MUSICXML_IMPORT.md](./docs/MUSICXML_IMPORT.md).

ABC import (#10). Tunes written in ABC notation — the text format of folk and session archives —
can now be brought into the editor, and the editor's own ABC and JSON exports round-trip back in.

### For musicians
- **Import ABC notation** — File menu → Import (paste, or open a `.abc` file) previews the tune's
  title, staves and bars and lists anything it cannot represent before you commit; importing is a
  single undo step. Notes, rests, chords, ties, tuplets, broken rhythm, keys and modes, pickups,
  several voices and chord symbols are all understood. Repeats, slurs, grace notes, ornaments and
  lyrics are skipped with a warning.
- **Re-open your exports** — the same dialog accepts the JSON the editor exports.
- **The toolbar tempo follows the score** — loading a score (a melody from the library, an ABC
  or JSON import, `loadScore`, `reset`) or calling `setBpm` now updates the toolbar's tempo, so
  the toolbar Play button plays at the score's tempo (an ABC jig with `Q:3/8=120` plays at 180
  instead of a stale 120). A tempo typed into the toolbar is a practice tempo: it changes only
  what the toolbar transport plays and never rewrites the score's BPM (#22).

### For developers
- `api.import('abc' | 'json', text)` replaces the score with structured feedback: `info`,
  `IMPORT_WARNINGS` (with `details.warnings`), or `IMPORT_FAILED` leaving the score untouched.
  `config.score.abc` seeds a `<RiffScore />` from ABC.
- `src/importers/abcImporter.ts` is a dependency-free ABC 2.1-subset parser; `importScoreText`
  is the shared ABC/JSON entry point. abcjs (dev-only) serves as a reference oracle in tests,
  alongside exporter round-trip tests over every bundled melody and a fast-check fuzz. See
  [docs/ABC_IMPORT.md](./docs/ABC_IMPORT.md).
- The toolbar tempo is seeded from `score.bpm` and re-synced on every `LOAD_SCORE`, `SET_BPM`
  and an undo/redo of either (one-way, per #22). `SetBpmCommand` returns a new `Score` instead
  of writing `bpm` in place, since the engine's `setScore` bails out on an identical reference.
  A load whose tempo equals the current `score.bpm` does not clear a toolbar override. The
  tempo input carries `aria-label="Tempo (BPM)"`; `ScoreAPI.bpmSync.test.tsx` drives the real
  toolbar.

M3 export & engraving fidelity. This closes the remaining practical gaps between the score model,
the rendered page, and the MusicXML/ABC that users share with notation apps.

### For musicians
- **MusicXML exports import more faithfully** — minor keys now carry `<mode>`, empty grand-staff
  staves export explicit whole-measure rests, tuplet chord members no longer duplicate bracket
  notations, and extended/altered chord symbols (9ths, 11ths, 13ths, add/alter tones) export with
  more of their harmonic detail. *(This affects the exported file only — how chords look and play
  inside the editor is unchanged.)*
- **ABC exports handle pickups and tuplets better** — pickup bars now emit their own temporary
  meter, and chord symbols anchored on fractional tuplet positions are no longer dropped.
- **Ties and beams line up with what you see** — cross-measure ties use the same key-aware/stretched
  layout as noteheads, and mixed dotted/16th rhythms now render primary, secondary, and partial beams
  instead of splitting the beat.

### For developers
- MusicXML/ABC chord anchors now quantize through the shared chord quantizer, so fractional tuplet
  positions are stable across exporters.
- MusicXML harmony export adds broader kind mapping and `<degree>` output for add/alter tones, plus
  stricter note-order/tuplet/rest behavior covered by exporter tests.
- `BeamGroup` now carries explicit per-level beam segments; the renderer draws primary, secondary,
  and beamlet spans from layout data instead of inferring full-width inner beams from duration.
- The MusicXML structural helper now validates staff duration streams, `<backup>` durations, note
  child order, tuplet notation placement, and full-measure rests; representative real exporter
  outputs — including a tuplet-containing score — run through this validator in Jest/CI. The
  official MusicXML 4.0 XSD-in-CI check (audit Phase 2) is **not** part of this release and remains
  an open verification item.

M4 page view. Page View leaves the experimental bucket: coordinates, ties, chord symbols, lasso
selection, the playback cursor and printing work on wrapped systems and later pages, and every
system reserves the vertical room its interactive and chord areas need.

### For musicians
- **Page View is no longer experimental** — notes, chords and the title/composer can be edited
  directly on the page, lasso selection and the playback cursor follow wrapped systems and later
  pages, and ties that cross a system or page break are drawn as two arcs.
- **Systems keep their distance** — each system reserves headroom for ledger notes, clefs and chord
  symbols, so chord symbols no longer land on the staff above and clicking a note near the bottom of
  a staff no longer opens a chord editor for the next system.
- **Over-wide bars fit the page** — a bar wider than the page is squeezed to fit instead of running
  off the right edge.
- **Printing keeps the editor usable** — the toolbar and footer come back after the print dialog
  closes, and page numbers and copyright print on every page.
- **Short scores stay compact** — the last page of a score (including a single-page score) is no
  longer stretched to fill the sheet; only full pages before it are vertically justified.
- **Measures line up with the page** — page layout now sizes bars exactly as they are drawn (same
  key-aware, cross-staff spacing), so justified systems end at the right margin and clicks, the
  playback cursor and chord symbols land where the notes are, in every key.
- **A standard page size by default** — the default staff size in page view is now 60% (a 7.6 mm
  staff, the standard for lead sheets, vocal lines and piano music), and chord symbols scale with
  the staff. A 32-bar lead sheet fits on one page plus a few bars instead of four; a 24-bar piano
  piece takes three pages instead of nine. Existing scores keep whatever staff size they saved.
- **Pages print at their real size** — each page prints at the physical Letter/A4 size, one page
  per sheet (it used to print at 75%), and the notation is always black on white regardless of the
  editor theme. Selected notes, the hover ghost, the playback cursor and lasso never print.
- **Loading a score keeps your view** — `loadScore()` with a score that has no layout keeps the
  current view mode, page size and margins instead of dropping back to scroll view.
- **Page view shows the score's title** — a score with a top-level title but no metadata block no
  longer shows "Untitled" in page view or print (and `getTitle()` agrees with the scroll view).
- **System spacing works** — the compact/normal/relaxed setting now changes the gap between
  systems in page view.
- **Clicks near chord symbols select the note** — the chord-symbol hit band now yields to any
  notehead it would otherwise cover (both views), and lasso selection in scroll view uses boxes
  centred on the noteheads, so a rectangle over the left half of a note selects it.
- **Beams read like engraved music** — in 4/4, four plain eighths on beats 1–2 or 3–4 share one
  beam (never across the middle of the bar; sixteenths and dotted rhythms still beam by the
  beat). A beamed group's stems follow the note farthest from the middle line, so adjacent
  groups no longer flip up/down, and beams slant gently — a step slants a quarter space and no
  leap slants more than one space; a group whose inner notes go beyond its outer ones is
  horizontal. In page view, beams and tuplet brackets now start and end on their stems in
  justified systems (they were drawn at the unstretched positions).
- **Engraved note spacing** — notes take the room engraved music gives them: a quarter about
  3.7 staff spaces, an eighth 2.6, a sixteenth 1.8 (they were roughly a third wider, eighths
  most of all), and the gap after a barline is two spaces instead of three. At the default page
  size a bar of eight eighths is now about 43 mm instead of 63, so a 32-bar lead sheet fits one
  page and a piano piece with running eighths gets three bars per system instead of two.
  Systems in page view are still justified to the margins.
- **Tuplet brackets sit on the beam side** — a beamed triplet whose notes straddle the middle line
  (G4–B4–D5) drew its beam below the notes but its bracket and "3" above them; the bracket now
  follows the beam, as engraved music does — also for a tuplet inside a longer beam (the third
  triplet of a 6/8 bar). Unbeamed tuplets are unchanged.
- **Beamed stems never come up short** — in a wide beamed group (a run that leaps more than a
  stem's length past its first note) the notes on the far side of the beam kept a stem as short
  as one staff space; every stem now reaches the minimum beamed length.
- **Staves make room for each other** — on a grand staff the distance between staves is no
  longer fixed: when beams, stems or ledger notes from both staves would meet in the gap, the
  lower staff moves down just enough to keep one staff space clear (per system in page view;
  systems and pages grow to match). Staves that need no room stay where they were. Space for
  lyrics is reserved the same way (`lyricLines` on a staff) ahead of the lyrics feature itself.
- **Ties engraved by the rules** — a tie now curves away from the stem the note is actually
  drawn with (a beamed note follows its beam), the outer notes of a tied chord curve outward and
  inner notes away from the chord's centre, and a note tied across a barline no longer re-shows
  its accidental (a later note on that line that reverts still gets its natural). On justified
  page-view systems of a grand staff, tie ends now land on the noteheads.
- **Stem lengths follow the engraving rule** — an unbeamed note on the second ledger line or
  beyond has its stem extended to the middle line instead of a fixed length, and 32nd and 64th
  notes get longer stems so their flags clear the notehead. Tuplet brackets and staff spacing
  see the same stems.
- **Flags and short rests no longer collide with what follows** — an unbeamed 16th, 32nd or
  64th note now leaves room for its flag before the next event, and 32nd and 64th rests (whose
  glyphs are wider than their rhythmic share) leave room for their glyph. Beamed runs are
  unchanged.

### For developers
- `SystemLayout` gains `paddingTop`/`paddingBottom` (reserved headroom, page coords); `height` is
  now the drawn extent of the staff block (staff spacing plus one staff height) instead of one staff
  height per stave. `distributeSystemsToPages` positions system slots and never lets a not-full page
  overflow the content area.
- `CONFIG.chordTrack.hitBandHalfHeight` and `MEASURE_HIT_AREA_HEIGHT` are the single source for the
  chord band and measure hit-area extents used by both rendering and page layout.
- `calculateStretchFactor` may return < 1.0 again for a single over-wide measure (compression
  instead of clipping).
- `useDragToSelect.handleMouseDown` accepts `{ svgElement, pageIndex }` for page-local lassos and
  blurs an open inline editor before `preventDefault()`; the measure hit area no longer stops
  `mousedown` propagation, so host click-outside handlers fire again. Page background clicks clear
  the selection and focus the editor like the scroll view.
- Lasso note boxes are ±10 px (under a staff space) around the notehead in both views; a
  regression test pins that a rectangle from a beamed bass group's beam to its lowest notehead
  selects only that staff. Browser-side checks must measure noteheads from the note hit-area rect
  or stems, not a `<text>` `boundingBox()`, which is Bravura's 4 em line box (~16 staff spaces).
- `openPrintDialog` registers `afterprint` before calling `window.print()`.
- `calculateAllMeasureWidths` / `calculateSingleMeasureWidth` derive from
  `calculateSynchronizedMeasureWidths` (exported from `scoreLayout.ts`), the same widths
  `Staff` renders with; `distributeSystemsToPages` never vertically justifies the last page.
- `DEFAULT_LAYOUT_CONFIG.staffSize` is 60. In page view the per-system chord track renders inside
  a `scale(staffScale)` group (positions in staff units), and `PageLayoutService` reserves the
  chord band scaled likewise.
- Page view renders inside a `ThemeOverride` with the light palette (`themeCSSVariables` and
  `ThemeOverride` are exported from `ThemeContext`). `PageContainer` sets `--riff-page-width/height`
  and `ScoreCanvas` sets `data-page-size`; `PrintService.preparePrint` injects the matching
  `@page { size }` rule and `ScoreEditor` calls it from `beforeprint` (flushing selection/hover
  state with `flushSync`), so browser-menu printing behaves like the Print button. `print.css` no
  longer carries dead selectors; transient overlays have stable classes (`riff-GhostPreview`,
  `riff-PlaybackCursor`, `riff-LassoRect`).
- `resolveScoreMetadata(score)` (MetadataService) is the single fallback for a score without a
  metadata block, used by the metadata track, `getMetadata`/`getTitle`, `SetMetadataCommand` and
  the Score Setup dialog. `TimelineService` no longer warns for rests on play.
  `distributeSystemsToPages` takes a `spacingMultiplier` (from `SYSTEM_SPACING_MULTIPLIERS`).
- `ChordTrack.clipHitBand` (with `CONFIG.chordTrack.noteHitGap`) clips the chord hit rect around
  intruding noteheads; page view passes each system's note Ys as `pageNoteYs`. `ScoreCanvas`
  lasso `notePositions` are top-left boxes in both views; the page-top chord inset constant is
  gone (the reserved system headroom already keeps chord text inside the content area).
- New tests: `useDragToSelect` hook contract, page-view interaction (propagation, lasso page
  placement, chord-track clearance), system headroom and pagination bounds, print restore in both
  event orderings.
- `calculateBeamingGroups` joins plain-eighth beat groups by the half bar in 4/4; `beaming.ts`
  exports `beamGroupDirection` (farthest note, mean tiebreak, on-line ⇒ down) and `beamRise`
  (concave ⇒ 0, `BEAMING.MAX_RISE_SPACES` by interval, `BEAMING.MAX_SLOPE` = 0.35;
  `TUPLET.MAX_SLOPE` follows it). Lane A/B fixtures `beaming-4-4-mixed` and
  `beaming-direction-slope` pin the rules. `Measure` takes `beamGroups`/`tupletGroups` from the
  stretched fallback layout whenever `stretchFactor !== 1`, like its other geometry.
- `NOTE_SPACING` (constants.ts) is the single spacing table: `UNIT` 11 px per √quant and
  pixel `MIN_WIDTH` floors, used by `getNoteWidth` and the grand-staff synchroniser
  (`system.ts`); `LAYOUT.MIN_WIDTH_FACTORS` is gone. `CONFIG.measurePaddingLeft` is 24.
  `noteSpacing.test.ts` pins widths in staff spaces, bar widths in mm at the 60% default, and
  synchroniser parity. All Lane A structured-fact snapshots and Lane B pixel baselines were
  regenerated (only horizontal facts changed).
- `calculateTupletBrackets` votes a bracket's side from each member's *effective* stem direction —
  its beam group's direction when beamed (the side `ChordGroup` draws the stem on), else its own
  `chordLayout.direction` — instead of the chord layout alone, whose tuplet-unified direction
  (`getTupletUnifiedDirection`) can disagree with `beamGroupDirection`. `tupletBracketSide.test.ts`
  pins it, including the `tuplet-mixed-stems` and `tuplet-triplets-6-8` fixtures run through
  `calculateMeasureLayout`. Lane A facts do not capture brackets (no snapshot change); those two
  fixtures' Lane B pixel baselines must be regenerated (`update_baselines=true`).
- `processBeamGroup`'s clearance pass measures each stem SIGNED (negative when the first-anchor
  beam line falls on the far side of a note) instead of with `Math.abs`, so the shift always
  restores `STEM.BEAMED_LENGTHS`; `beamingRules.test.ts` and a fourth bar of the
  `beaming-direction-slope` fixture pin both directions.
- `engines/layout/vertical.ts`: `calculateMeasureExtent` / `unionExtents` (drawn extent per
  measure), `lyricBandHeight` / `lyricLineBaseline` (from `LYRICS`), and `calculateStaffOffsets`
  (content-aware distance, floor `CONFIG.staffSpacing`, gap `STAFF_DISTANCE.MIN_CLEARANCE`).
  `ScoreLayout.vertical` and `StaffLayout.y` carry it in scroll view; `SystemLayout.staffOffsets`,
  `height`, `paddingTop`/`paddingBottom` carry it per system in page view, and
  `distributeSystemsToPages` now packs per-system slot heights (the uniform `systemHeight`
  argument is gone). `Staff.lyricLines?: number` is the model hook for the reserved band.
- `engines/layout/ties.ts` `tieCurveDirection` (stem-aware, chord-aware). `utils/ties.ts`
  `collectTieStops` resolves tie continuations once per staff; `resolveMeasureAccidentals`,
  `calculateMeasureLayout`, `calculateSystemLayout`, `useMeasureLayout`, `useAccidentalContext`
  and `Measure` take the resulting `tieStops` so width reservation and the drawn glyph agree.
  `Staff.renderTies` re-lays justified measures out with their synchronized positions. `Stem`
  renders `line.riff-Stem[data-testid="stem"]`.
- `unbeamedStemEnd` (engines/layout/stems.ts): value-dependent length (`STEM.LENGTHS`:
  default 44, thirtysecond 48, sixtyfourth 56) extended to `MIDDLE_LINE_Y` when short of it;
  used by `calculateStemGeometry`, `calculateMeasureExtent` and the tuplet bracket's stem tips.
- `engines/layout/ink.ts` `inkAdvance`: minimum advance from an event's rightmost ink
  (`NOTE_SPACING.INK`: flag extent by stem side, rest and head half-widths, plus a gap; the next event's left ink counts too),
  applied in `getEventMetrics` and the grand-staff synchronizer's segment widths. Beaming's
  grouping is exposed as `groupBeamableEvents` / `beamedEventIds` (meter-dependent, x-free) so
  both engines know which notes carry flags; `calculateMeasureLayout` and `calculateSystemLayout`
  take a `timeSignature` for it, and the synchronizer's measures carry their staff's `clef` so a
  flagged note reserves the flag on its actual stem side (a tuplet member's: the tuplet's unified
  direction, via `getTupletUnifiedDirection`, now exported from `tuplets.ts`; tuplet widths are
  raised to the bound too).

## [1.0.0-alpha.16] - 2026-06-13

Closes the loop on the M2 interactive-correctness work — the four deferred follow-ups (#261, #263,
#264, #257) — then hardens the branch with a multi-dimension adversarial QA pass before release.
Also formalizes the tuplet layout engine's verified breadth into the visual corpus. Shaped by a deep
QA audit (24 findings triaged) and four Codex reviews.

### For musicians
- **Enter no longer drops a note** appended just past the end of a full last bar — it creates the
  next bar and places it, matching what a mouse click already did (#263).
- **Cross-staff cursor finds tuplet space** — moving up/down into a triplet's free space lands on a
  fillable ghost ready for the next note, instead of jumping to the first note of the bar or onto a
  blank slot (#264).
- **Undo restores your place** — undoing a delete that emptied a bar puts the cursor back on the
  recovered note; and if you'd moved on to a chord symbol, undo keeps the chord selected.
- **Deleting re-anchors the cursor** — deleting one note of a chord, or one of several notes in a bar
  (by click or arrow keys), now moves the cursor to a neighbor instead of clearing the selection.
- **Playback matches the notation** — a tie sounds only when it actually connects to the next note,
  so ties across tuplets and ties interrupted by a rest play correctly (#261).
- **Chord-track navigation is reliable** — returning from the chord track (Cmd+Down) lands in the
  chord's real bar and can land on a rest, instead of jumping to the wrong measure or getting stuck.

### For developers
- **#261** — `TimelineService` tie resolution now routes through the `findTieTarget` SSOT (was a
  private float-adjacency heuristic), with tail-tracking for multi-note chains and grid-correct merged
  durations; playback can no longer disagree with render/export about what a tie connects to.
- **#263** — `addNoteToMeasure` gained a phantom-target guard (create-then-place), gated so the
  existing capacity-fail auto-advance recursion is untouched.
- **#264** — cross-staff vertical navigation surfaces a tuplet-fill ghost via the shared stops SSOT;
  the staff-cycle path no longer lands on a reserved slot.
- **#257** — selection is restored on undo of an emptying delete (a single-slot pending-restore stash,
  cleared once the user moves on, chord-track-aware).
- **Pre-release QA hardening** — transpose commands no longer corrupt the model on a stale
  `staffIndex`; `ToggleRestCommand` no longer grows its undo snapshot on redo; `select()` reports
  `EVENT_/NOTE_NOT_FOUND` for out-of-range indices; `chordTrackFocused` is paired with `chordId`
  everywhere it's cleared.
- **Tuplet layout verified + locked** — 25 new visual fixtures (non-triplet ratios, 16th/quarter
  bases, mid-bar, beat-spanning, rest/chord-inside, compound meter, non-uniform members) with
  render-free oracles and seeded pixel baselines; **#245** re-scoped (rendering verified — #237's
  internal quant precision stays open).
- Filed pre-existing findings for follow-up: capacity-SSOT across playback/layout (#254), chord
  re-anchor/pickup timing (#255), tuplet-fill selection (#268), export tie-over-rest (#269), page-view
  ties (#270), and others (#271, #272).

## [1.0.0-alpha.15] - 2026-06-12

Interactive correctness (roadmap M2, #242) — the editor now enforces structural invariants where
edits enter the model, so tuplets, ties, deletes, and time-signature changes can't silently corrupt a
bar. Tuplets become fully editable (insert between members, keyboard step-through, fill freed slots),
refusals are clear instead of silent, and reflow keeps tuplets and grand staves intact (#256). Adds a
unified status/refusal vocabulary shared by the API and UI, a two-lane visual/engraving regression
harness (#252), and the fixes from two adversarial QA passes plus three Codex reviews.

### For musicians
- **Tuplets are fully editable** — insert a note between two members, step through them by keyboard,
  and drop a note into a tuplet's free space (a freed slot now renders correctly).
- **Make/Unmake tuplet never corrupts a bar** — a mixed-duration selection is refused, and removing a
  tuplet that wouldn't fit is refused (was a silent overfill), pickups included.
- **The cursor tells the truth** — where a note can't be placed (full tuplet/bar) the ghost greys out
  with an "X" and the footer explains why, instead of vanishing; it never lands on blank tuplet space.
- **Predictable, safe editing** — deleting a note shifts the measure left (no surprise rests),
  selection re-anchors sensibly, and a duration/dot or time-signature change that won't fit is refused
  with a gentle status (not a pulsing-red error). Adding a note onto a rest converts the rest.
- **Time-signature changes stay intact** — tuplets aren't split into broken fragments, grand staves
  stay aligned, oversized notes re-bar cleanly, and reflowed scores export valid MusicXML/ABC.

### For developers
- **Structural invariants at the boundary (#242)** — capacity SSOT (`getMeasureCapacity`) +
  measure/score validation; tuplet completeness/integrality guard; tuplet-as-fixed-span container;
  shift-left delete; tie-validity SSOT (`findTieTarget`); selection repair + `loadScore` validation;
  chordTrack re-anchoring across structural edits; "overflow is never silent" reject-with-feedback.
- **Reflow × tuplet (#256)** — reflow treats a tuplet group as atomic (never split), re-bars oversized
  notes in bar-sized chunks, equalises grand-staff measure counts, and refuses an unfittable change.
- **Status / refusal unification** — one `RefusalCode` registry (`src/refusals.ts`) backs the API
  `Result`, footer status, ghost, and the (now severity-aware) transient banner; `Result.code`/`status`
  are compile-checked. One canonical `PreviewNote` type.
- **API & navigation** — `move()` steps through a tuplet-fill ghost (and discards a stale one when
  navigation leaves its bar); `selectAtQuant` uses tuplet footprint; result codes/severities are
  single-sourced; reserved tuplet slots are never a selection/landing target.
- **Visual / engraving regression harness (#252)** — a two-lane Playwright suite renders 59 fixtures
  through the live library against committed linux pixel baselines, plus five engraving fixes.
- **Quality** — two deep multi-agent QA passes + three Codex reviews drove 23 confirmed fixes
  (tuplet guards, reserved-slot SSOT via shared `eventsWithoutTuplet`, measure-undo on desynced grand
  staves, getTupletRun robustness, a11y roles), each double-checked and regression-tested.

## [1.0.0-alpha.14] - 2026-06-05

Key-aware transpose spelling (roadmap M2, #239) — chromatic and arrow-key
transposition now choose clean enharmonic spellings from the key signature instead
of accumulating double/triple accidentals, with a consistent octave jump and a
corrected diatonic-steps contract — plus a fix for a measure freezing after its
notes were deleted.

### For musicians
- **Transpose spells notes cleanly (#239)** — transposing now picks sensible sharps/flats from the key signature instead of piling up double and triple accidentals (a repeated semitone shift used to drift E♭ → F♭ → G𝄫 → A𝄫𝄫…). In-key notes use the key's own spelling; out-of-key notes follow the direction you move (up → sharp, down → flat). The sounding pitch is never changed — only how it's written.
- **Shift+Arrow is consistently one octave (#239)** — the keyboard octave jump now moves a true octave in every case.
- **Fixed: deleting the notes in a measure could freeze it** — after deleting a note you were hovering, that measure stopped responding (no hover preview, clicks ignored) while the rest of the score worked. You can now keep editing the emptied measure normally.

### For developers
- **`api.transposeDiatonic(N)` now means N literal diatonic steps (#239).** The previous `|steps| == 12 → 7` coercion was removed, so `transposeDiatonic(12)` now moves 12 steps (C4 → A5) instead of being silently collapsed to an octave (C5). **Behavior change** for any embedder that passed 12/−12 and relied on the octave coercion (Shift+Arrow still moves an octave — the keyboard now sends ±7 directly).
- **Key-aware chromatic spelling (#239).** New shared `spellPitchInKey(target, key, prefer)` (in `keyResolution.ts`) is the enharmonic policy behind `ChromaticTransposeCommand`: in-key pitch classes take the key's diatonic spelling, otherwise ≤1 accidental with a natural preferred and the black-key tie broken by direction. It is sounding-pitch-preserving (`Note.midi` is invariant). The chromatic command resolves the key per target staff, so grand-staff selections spell each note in its own key.
- **Internal rename:** `TransposeSelectionCommand`'s diatonic-steps parameter was misnamed `semitones`; renamed to `steps` (the public `transpose(semitones)` and `transposeDiatonic(steps)` are unchanged). Lossless transpose undo (contract C3) is unaffected.
- **Fix: stuck note-hover froze a just-emptied measure.** A notehead deleted while hovered unmounts without firing `onMouseLeave`, leaving the measure's `isNoteHovered` stuck `true` — which suppressed the hover preview and made `useMeasureInteraction`'s move/click handlers early-return. `useMeasureInteraction` now clears the hover when the measure's content signature changes (React's "adjust state on prop change" pattern). Regression-tested.

## [1.0.0-alpha.13] - 2026-06-04

A truth-in-advertising pass (roadmap milestone M1): making every promise the editor
makes either correct or honestly scoped. The headline fix is that the programmatic
`api.play()` now plays the chord track, not just the melody; the rest is API and
documentation accuracy — non-existent method names removed, drifted type docs
corrected, a broken cookbook recipe fixed, and the `on('batch')` event finally
delivering its label.

### For musicians
- **Programmatic playback now includes the chords** — when an embedding app starts playback through the editor's API, the chord accompaniment plays alongside the melody, exactly like the on-screen Play button. (If you press Play in the app, this already worked; this fixes the API path.)
- **Start a score on an alto or tenor staff** — single alto/tenor staves can now be created from configuration and from "reset", matching the clef menu that already offered them.
- **Fuller keyboard reference** — the documented shortcuts now include accidentals (`-` / `=` / `0` for flat/sharp/natural), staff switching (`Alt+↑/↓`), the playback variants (`P`, `Shift+Space`, `Shift+Alt+Space`), and fullscreen (`Cmd/Ctrl+Shift+F`), which were bound but undocumented.
- **Page View is labeled experimental** — it's still in active development with known multi-system layout defects, so it's now clearly marked rather than presented as finished.

### For developers
- **`api.play()` chord parity** — routed through `scheduleScorePlayback` with the score (was the melody-only `scheduleTonePlayback`), so the API and the UI share one transport. Honors the configured chord playback (`config.chord.playback` — what `getChordPlayback()` reports), so `enabled: false` or a custom velocity is respected; falls back to defaults. Chordless scores are unaffected; `pause`/`stop`/`rewind` already dispose the chord part. The previously-untested `createChordPlaybackEvents` generator is now pinned with unit tests (timing, truncation, velocity, time-signature). *(Carve-out from #242 `api-play-ignores-chords`.)*
- **`'batch'` event delivers `payload.label`** — `commitTransaction(label)` threads a label to a `BatchCommand`, but `ScoreEngine.commitBatch` had dropped it from the emitted payload, so `payload.label` was always `undefined` despite the type, the command, and the documented examples all expecting it. Now copied through (defaults to `'Batch Action'`).
- **`StaffTemplate` gains `'alto' | 'tenor'`** — added to the type, `generateStaves`, and `reset()`; programmatic staff config now matches `setClef`. No rendering work — the geometry was already correct and regression-tested.
- **`getScore()` / `on()` coherence contract documented** — `getScore()` reads engine state synchronously and authoritatively (reflects a just-issued imperative mutation); `on('score')`/`on('selection')` fire after the React commit and may coalesce a burst of mutations. Read back results with `getScore()`; use `on(...)` to react to changes.
- **API reference accuracy pass** (`docs/API.md`) — 6 implemented methods that were missing are now documented (`setAccidentalDisplay`, `resetLayoutConfig`, `deleteSelectedChord`, `focusChordTrack`, `blurChordTrack`, `isChordTrackFocused`); 5 signatures corrected (`addToSelection`/`selectRangeTo` `noteIndex?`, `addNote`/`addRest` `options.mode`, `loadScore(score)`); the `'batch'` payload and `result` shapes corrected; section numbering de-duplicated; version synced.
- **Data-model docs corrected** (`docs/DATA_MODEL.md`, `docs/CONFIGURATION.md`) — `ChordSymbol` documented as measure-local `{ measure, quant }` (not the legacy global quant); the inline `ScoreEvent.tuplet` shape (`ratio`/`groupSize`/`position`) replaces the non-existent `TupletInfo`; added `Note.accidentalDisplay`, `Score.schemaVersion` (= 2), `metadata`/`layout`, and `ScoreEvent.chord`; `id` fields typed `string`; `StaffTemplate`/clef enums and chord-notation union corrected.
- **Cookbook recipe fixed** (`docs/COOKBOOK.md`) — the "Add a Chord Progression" recipe was a silent no-op: chords anchor only where a note/rest already exists, so on a fresh (empty) score every `addChord` returned `INVALID_POSITION` and added nothing. The recipe now adds a note per measure first, and a test runs the exact published recipe so it can't regress. A dead cross-reference anchor was repointed.
- **Honest labeling** — the never-built grand→single "merge" mode was removed from `SetSingleStaffCommand`'s JSDoc (it only does a "keep" reduction); `setChordDisplay`/`setChordPlayback`, copy/paste, and import remain consistently labeled as stubs / Coming Soon; a stale `@status partial` example and the false "export throws" doc were corrected.
- **Roadmap updated** — M1 marked shipped on `dev` with its load-bearing "fact-checked" claims corrected to match the code.

## [1.0.0-alpha.12] - 2026-06-04

A correctness pass on the accidental model end-to-end — one shared resolver behind
the canvas and both exporters, a display-policy field, enharmonic key handling — plus
meter-aware beaming and grand-staff/pickup MusicXML.

### For musicians
- **Alto and tenor key signatures are correct now** — the sharps and flats sit on their proper lines and spaces (an alto F♯, for example, no longer lands on the C line). Treble and bass were already right. ([#233](https://github.com/joekotvas/riffscore/issues/233))
- **Compound meters beam correctly** — 6/8, 9/8 and 12/8 group their eighth-notes in threes by the dotted-quarter beat (6/8 as two groups of three), and 3/8 beams its whole bar as a single group, instead of beaming as though every bar were 4/4. ([#241](https://github.com/joekotvas/riffscore/issues/241))
- **Grand staff and pickup bars export cleanly to MusicXML** — a grand staff now exports as a single braced two-staff piano part (instead of two separate parts), and a pickup bar exports as a proper anacrusis, so other notation apps import your music correctly. ([#240](https://github.com/joekotvas/riffscore/issues/240))
- **Rare flat-minor keys export with the right signature** — the handful of keys that only have a "spelled-out" flat name (D♭, G♭ and C♭ minor) now export and display as their everyday equivalents (C♯, F♯ and B minor) instead of quietly turning into C major. These keys can't be picked in the app, so you'd only ever hit this by loading a file that used one. ([#238](https://github.com/joekotvas/riffscore/issues/238))
- **Accidentals match between the screen and your exports** — the sharps, flats and naturals drawn on the staff are now decided the exact same way as the ones written into MusicXML and ABC files, so a saved file always matches what you saw. Cautionary naturals (the ♮ that cancels an earlier sharp or flat in a bar) also get proper breathing room now instead of crowding the note. ([#234](https://github.com/joekotvas/riffscore/issues/234))
- **Control how an accidental is shown** — a note's accidental can now be forced to show, hidden, or marked as a parenthesized cautionary "(♮)" reminder — all independently of the pitch it sounds. Available through the editor's API today (a toolbar button is coming). ([#236](https://github.com/joekotvas/riffscore/issues/236))

### For developers
- `KEY_SIGNATURE_OFFSETS` is now **derived** from each accidental's conventional engraving pitch via the shared clef geometry (`getClefReference`), instead of a hand-authored offset table — so key-signature glyphs and notes share one source and can't drift apart (the root cause of the alto/tenor bug). Verified by a geometry-oracle test that renders `ScoreHeader` and checks each glyph sits on its letter's line via the production `getPitchForOffset`. ([#233](https://github.com/joekotvas/riffscore/issues/233), [#235](https://github.com/joekotvas/riffscore/issues/235))
- **Meter-aware beaming**: the beam-group beat boundary is derived from the time signature (`getBeamBeatQuants`) and threaded through the layout SSOT (`scoreLayout`), replacing the hard-coded `quantsPerMeasure / 4`; 4/4 output is provably unchanged. ([#241](https://github.com/joekotvas/riffscore/issues/241))
- **MusicXML structure**: a multi-staff (grand-staff) score exports as one `<part>` with `<staves>`, per-staff `<clef number>`, `<staff>` note tagging, a per-measure `<backup>`, and a braced `<part-group>`; `Measure.isPickup` emits `<measure number="0" implicit="yes">`. ([#240](https://github.com/joekotvas/riffscore/issues/240))
- **Enharmonic key canonicalization**: a new `canonicalizeKeySignature` (in `keyResolution`) respells theoretical keys whose signature exceeds ±7 accidentals (D♭/G♭/C♭ minor = 8/9/10 flats) to their canonical twin (C♯m/F♯m/Bm), and *only* those — valid keys like F♯ major pass through untouched. It's applied at the `migrateScore` load boundary so the header, the inline accidental resolver, and both exporters all operate on one first-class key, and again inside each exporter as defense-in-depth. Replaces the silent fall-back to C / `<fifths>0`. ([#238](https://github.com/joekotvas/riffscore/issues/238))
- **Unified accidental resolver**: the on-screen renderer and the MusicXML/ABC exporters now share ONE measure-memory engine (`MeasureAccidentalState` + `resolveMeasureAccidentals`, relocated to the neutral `utils/accidentalContext`); `useAccidentalContext` is a thin memoized wrapper. The key signature is threaded through `calculateMeasureLayout`/`calculateSystemLayout` so spacing reserves width from the *resolved glyph* (cancelling naturals included) rather than from `pitchHasAlteration`; the resolver uses Tonal's parsed letter, not `pitch.charAt(0)`; renderer, layout and exporters all read the score-level key; and `note.accidental` (a derived mirror) is reconciled from pitch at load. ([#234](https://github.com/joekotvas/riffscore/issues/234))
- **Accidental display-policy field**: `Note.accidentalDisplay` (`'auto' | 'show' | 'hide' | 'courtesy'`) — policy-only, never a glyph name (contract C1), orthogonal to the sounding pitch. The shared `resolve` returns `{ alt, parenthesized }`; wired through the renderer (SMuFL parenthesis glyphs for courtesy), MusicXML (`parentheses="yes"`, forced, or suppressed `<accidental>` while `<alter>` is unconditional), and ABC (best-effort — `hide` degrades to `auto` since ABC encodes pitch in the accidental token). New `setAccidentalDisplay(policy)` API method; `toggleAccidental` stays a 3-state sounding cycle. Undo of `setAccidentalDisplay` correctly *removes* the field from a previously-`auto` note (Object.assign-based undo couldn't delete an added key) — a general `UpdateNoteCommand` undo fix verified against the transpose lossless-undo property tests. ([#236](https://github.com/joekotvas/riffscore/issues/236))
- **Schema version → 2**: bumped because #238 and #234 added migration steps (key canonicalization + `note.accidental` reconciliation) inside `migrateScore`. Without the bump, the idempotency fast-path returned any v1-stamped score verbatim, so a score saved by a prior release (e.g. carrying a theoretical flat-minor key or a stale mirror) would skip the new normalization. v1 scores now re-migrate on load. ([#234](https://github.com/joekotvas/riffscore/issues/234), [#238](https://github.com/joekotvas/riffscore/issues/238))
- **Docs**: published [`docs/ROADMAP.md`](docs/ROADMAP.md) — a sequenced, independently fact-checked plan to a defensible 1.0, organized as promise-integrity milestones (M1 truth-in-advertising → M6 post-1.0 expansion).

## [1.0.0-alpha.11] - 2026-06-03

A foundational correctness pass focused on music theory, engraving, and export —
the parts that have to be *right*, not just present. Built as seven parallel
workstreams and woven together with a cross-lane QA review, backed by 2,433 tests.

### For musicians

- **Sharps, flats, and naturals now actually work.** Adding an accidental changes the note you see *and* hear — before, the button didn't affect the pitch at all.
- **Every minor key is correct now** — the key signature displays properly and new notes snap to the key.
- **Accidentals behave like real notation within a bar** — they carry to the end of the measure, aren't repeated needlessly, show a natural to cancel, and reset at each barline.
- **Alto and tenor clefs put notes on the right lines** (and the clef symbol lines up) — they were previously reading from treble-clef positions.
- **Entering notes in a key works right after you click an existing note** — the key signature is no longer ignored.
- **Spacing around accidentals is consistent**, including on loaded melodies and across a grand staff.
- **Exporting to MusicXML keeps your sharps and flats** (the actual pitch was being lost) and writes clean, non-redundant accidentals.
- **Triplets and other tuplets export with the correct rhythm** — their durations were being rounded off.
- **Exporting to ABC** handles double-sharps/flats, cancels accidentals properly, and orders the headers correctly.
- **Undo after transposing restores your music exactly** — no corruption at the top or bottom of the keyboard, and no spelling drift.
- **Chord symbols land in the right place** when you open a saved score or switch demo melodies.

### For developers

- **Pitch (absolute SPN) is now the single source of truth** for alteration; `note.accidental` is a derived mirror, computed at read time rather than trusted as stored. *(One consequence: the accidental toggle is a 3-state cycle — natural→sharp→flat. The explicit-natural/courtesy distinction moves to a future display-policy field, [#236](https://github.com/joekotvas/riffscore/issues/236).)*
- **Single-source clef geometry** — one `getClefReference`-derived pitch↔offset formula replaces the dual lookup tables; the forward and inverse mappings are true inverses across all clefs (tenor reference corrected).
- **Shared `measureAccidentals` resolver** unifies measure-local accidental logic across the MusicXML and ABC exporters (the renderer is proven equivalent), removing duplicate implementations.
- **MusicXML** emits `<alter>` from `Note.get(pitch).alt`, context-aware `<accidental>`, per-score `<divisions>` = LCM of tuplet denominators, and `<time-modification>`/`<normal-type>`.
- **Synchronous layout/metadata API getters read the live engine**, fixing stale reads right after their setters ([#230](https://github.com/joekotvas/riffscore/issues/230)).
- **Mode-aware key resolution** (`keyResolution.ts`) via Tonal `Key.minorKey`/`Key.majorKey`, routed through the music service, accidental context, and chord utilities.
- **Lossless command undo** for the transpose commands via a full pre-image snapshot (replaces corrupting inverse re-transposition).
- **Migration runs at the load boundary** (`LoadScoreCommand`): stamps `schemaVersion` and decodes any legacy global-quant chord positions with the engine's nominal convention (`measure*quantsPerMeasure + quant`), so they round-trip through playback.
- **Correct SMuFL glyphs** (E26x) for accidentals, replacing legacy Unicode.
- **Verification scaffolding** — fast-check property harness, SVG geometry oracle, SMuFL codepoint registry, MusicXML duration-sum oracle (wired to real output), `fast-xml-parser`/`abcjs`/XSD fixtures, and a CI workflow. New suites are oracle-backed and mutation-verified.

### Known limitations

- Alto/tenor **key-signature** glyphs still render on the wrong lines ([#233](https://github.com/joekotvas/riffscore/issues/233)) — note positions are fixed, key-signature positions are not yet. Other deferred follow-ups are tracked in [#234](https://github.com/joekotvas/riffscore/issues/234)–[#242](https://github.com/joekotvas/riffscore/issues/242).

## [1.0.0-alpha.10] - 2026-06-03

### Added
- **Page View & Print ([#174](https://github.com/joekotvas/riffscore/issues/174))**: Complete page view mode with professional document layout.
  - **Multi-System Rendering**: Automatic system breaks with first system indent and justified measures.
  - **Multi-Page Pagination**: True page breaks with 24px visual gap between pages.
  - **Page Layout Options**: Letter/A4 page sizes, Narrow/Normal/Wide margins, 50-150% staff size, Compact/Normal/Relaxed system spacing.
  - **Score Setup Dialog**: Metadata and layout configuration with live preview (`Cmd+,` / `Ctrl+,`).
  - **Inline Metadata Editing**: Click-to-edit title, composer, lyricist, and copyright directly on the page.
  - **Page Numbers**: Centered at bottom of each page; copyright on page 1 only.
  - **Print Support**: Native browser print dialog via `Cmd+P` / `Ctrl+P` with clean PDF output.
  - **View Toggle**: Toolbar button and keyboard shortcut (`Cmd+\` / `Ctrl+\`) to switch between scroll and page view.
  - **Export Integration**: ABC and MusicXML exports include metadata fields.
  - **New Services**: `PageLayoutService` for layout calculations, `MetadataService` for validation.
  - **New Commands**: `SetViewModeCommand`, `SetLayoutConfigCommand`, `SetMetadataCommand`.
  - **New API Methods**: `getViewMode()`, `setViewMode()`, `toggleViewMode()`, `getLayoutConfig()`, `setLayoutConfig()`, `getMetadata()`, `setMetadata()`, `getTitle()`, `setTitle()`, `getComposer()`, `setComposer()`, etc.
- **Release Workflow Documentation**: New [RELEASE_WORKFLOW.md](docs/RELEASE_WORKFLOW.md) with step-by-step checklist for version releases, including verification, changelog updates, GitHub releases, and LinkedIn announcements.
- **ADR-016: Measure-Relative X Positioning**: Design decision documenting the coordinate system migration for system breaks support. See [ADR-016](docs/adr/016-measure-relative-x.md).
- **Measure Index Utilities ([#227](https://github.com/joekotvas/riffscore/issues/227))**: New `@/utils/measureIndex` module with conversion helpers:
  - `toDisplayMeasureNumber()` - Convert 0-based index to 1-based display number
  - `toInternalMeasureIndex()` - Convert 1-based display to 0-based index
  - `isValidMeasureIndex()` - Validate measure index bounds
  - `clampMeasureIndex()` - Clamp index to valid range

### Changed
- **Chord Input UX ([#220](https://github.com/joekotvas/riffscore/issues/220))**:
  - Raised chord baseline height for better visual separation from staff.
  - Simplified placeholder text to "Cm7".
  - Tab/Shift+Tab now stays in edit mode when at the last/first chord position instead of closing the editor.

### Breaking Changes
- **API Measure Indices Now 0-Based ([#227](https://github.com/joekotvas/riffscore/issues/227))**: All API methods now use 0-based measure indices for consistency with standard programming conventions. This affects:
  - `select(measureIndex, ...)` - was `select(measureNum, ...)` with 1-based input
  - `selectAtQuant(measureIndex, quant, ...)` - was 1-based
  - `addToSelection(measureIndex, ...)` - was 1-based
  - `selectRangeTo(measureIndex, ...)` - was 1-based
  - `selectEvent(measureIndex, ...)` - was 1-based

  **Migration**: Change `select(1)` to `select(0)` for first measure, `select(2)` to `select(1)` for second measure, etc. For user-facing display, use `toDisplayMeasureNumber()` from `@/utils/measureIndex`.

### Refactoring
- **Measure-Relative X Positioning ([#204](https://github.com/joekotvas/riffscore/issues/204))**: Complete migration to measure-relative coordinates to prepare for system breaks (multi-line rendering).
  - **ScoreLayout API**: `getX({ measure, quant })` now returns measure-relative X; `getX.measureOrigin({ measure })` returns absolute origin.
  - **ChordSymbol Data Model**: Chords now use `{ measure, quant }` instead of global quant. Old scores auto-migrate.
  - **Layout Types**: `NoteLayout.x` and `EventLayout.x` renamed to `localX` (measure-relative).
  - **Cursor & Hit Detection**: Updated `useCursorLayout`, `ScoreCanvas`, and `useDragToSelect` to use new coordinate system.
  - **Deprecations**: `quantToX()` and `xToNearestQuant()` in `coordinateUtils.ts` deprecated in favor of measure-aware lookups.
  - See [migration spec](docs/migration/measure-relative-x-spec.md) for full details.

### Fixed
- Resolved a TypeScript error in `measure.test.ts` and an ESLint error in `EditorFooter.tsx` that were blocking a clean `typecheck`/`lint`. The zoom control now derives its displayed value during render instead of synchronizing state in a `useEffect` (avoiding cascading renders), with no change in behavior.

### Documentation
- **Correctness Audit, Verification Strategy & QA ([docs/audit/](docs/audit/))**: Added a multi-dimensional music-theory/typesetting/edge-case audit (verified findings grouped into root-cause clusters with a phased remediation plan), a layered verification strategy (unit / property / golden-structural / reference-oracle / browser-geometry), and an independent QA of both. These establish the correctness remediation roadmap for subsequent releases; they document known gaps and do not change runtime behavior.

## [1.0.0-alpha.9] - 2026-02-13

### Added
- **TypeScript Maintenance**: Added `typecheck` script to `package.json` for isolated TypeScript validation (`npm run typecheck`).

### Fixed
- **Playback Logic**: Resolved a critical bug where playback from selection used event indices instead of rhythmic quants, causing incorrect positioning in complex rhythms.
- **Test Isolation**: Improved `generateScore.test.ts` to ensure consistent ID generation and true test isolation.
- **Code Quality**: Eliminated redundant type definitions in the demo page by leveraging shared API types.
- **Style Mock**: Cleaned up `styleMock.js` while maintaining ESLint compatibility.

## [1.0.0-alpha.8] - 2026-02-12

### Added
- **Chord Symbols Feature ([#29](https://github.com/joekotvas/riffscore/issues/29))**: Full chord track implementation with display, editing, and playback support.
  - **Chord Track Model**: Single chord track per score with quant-anchored symbols rendered above the top staff (FR-01–FR-04).
  - **Chord Parsing**: Accepts common chord input formats including quality variants (`Cmaj`, `CM`, `CΔ`), minor (`Cm`, `C-`), sevenths, extensions, alterations, and slash chords (FR-10).
  - **Click-to-Edit Interaction**: Click empty space to create, click existing chord to edit, Cmd/Ctrl+Click to select without editing (FR-08, FR-12).
  - **Inline Text Input**: ChordInput component with validation, error display, and keyboard navigation — Tab/Shift+Tab to move between chords (FR-09, FR-11).
  - **Chord Commands**: `AddChordCommand`, `UpdateChordCommand`, `RemoveChordCommand` with full undo/redo support (FR-29).
  - **Notation Conversion**: ChordNotationConverter service supporting letter names, Roman numerals, Nashville numbers, and solfège (FR-05, FR-06).
  - **Audio Feedback**: Selecting a chord plays its voicing for immediate feedback (FR-15a, FR-15b).
  - **Export Support**: Chord symbols export to ABC (annotation syntax) and MusicXML (`<harmony>` elements) (FR-27, FR-28).
  - **Programmatic API**: Full chord CRUD available via public API with fluent chaining and structured feedback (FR-29–FR-32).
  - **Accessibility**: Screen reader labels, ARIA attributes, focus management, and keyboard navigation (NFR-03–NFR-07).
  - **Chord Services**: ChordParser, ChordNotationConverter, ChordVoicing, ChordQuants, and ChordAccessibility modules.
  - **Comprehensive Tests**: Full test coverage across commands, components (ChordInput, ChordSymbol, ChordTrack), hooks (useChordTrack), and services (ChordService).

### Fixed
- **ESLint Compliance**: Resolved all lint errors and warnings (unused vars, testing-library/no-node-access, React Compiler memoization).

## [1.0.0-alpha.7] - 2026-01-05

### Added
- **Advance Cursor Model**: Entry methods (`addNote`, `addRest`) now automatically advance the cursor to the next rhythmic slot. Modifier methods (`addTone`, `setDuration`, `setAccidental`, `toggleTie`) now operate on the *currently selected event* ([PR #199](https://github.com/joekotvas/RiffScore/pull/199)).
- **InsertEventCommand**: New atomic command for event insertion that accepts complete `ScoreEvent` objects, ensuring all properties (tuplets, ties, IDs) are preserved across measure overflows ([ADR-014](docs/adr/014-complete-event-objects.md), [PR #199](https://github.com/joekotvas/RiffScore/pull/199)).
- **Structured API Feedback**: Public API (`window.riffScore`) now implements a **Fail-Soft** pattern. Methods return a structured `Result` object (`ok`, `status`, `message`, `code`) instead of failing silently or logging console warnings ([Issue #169](https://github.com/joekotvas/RiffScore/issues/169), [PR #198](https://github.com/joekotvas/RiffScore/pull/198)).
- **Sticky Error State**: Added `api.hasError` flag which persists if any operation in a fluent chain fails, making validation easier.
- **Batch Result Collection**: Added `api.collect(callback)` to aggregate results from multiple operations into a single report.
- **Bundled Font Assets**: The Bravura (SMuFL) font is now bundled with the library assets (~280KB) and auto-loaded via CSS, providing a zero-config experience for consumers ([Issue #193](https://github.com/joekotvas/RiffScore/issues/193), [PR #195](https://github.com/joekotvas/RiffScore/pull/195)).
- **Documentation**: New [ADR 011: Structured API Feedback](docs/adr/011-structured-api-feedback.md), [ADR 012: Bundled Font Assets](docs/adr/012-bundled-font-assets.md), [ADR 013: Deferred Audio Loading](docs/adr/013-deferred-audio-loading.md), and [ADR 014: Complete Event Objects for Commands](docs/adr/014-complete-event-objects.md).

### Changed
- **Unified Navigation**: Horizontal navigation now consistently enters a "Ghost Cursor" append position when moving right past the last event of a measure, unifying keyboard and API navigation behavior ([Issue #203](https://github.com/joekotvas/RiffScore/issues/203)).
- **API Navigation**: API `move()` now supports navigating to append positions across measures, even if the target measure is currently empty.
- **Utility Refactoring**: Modularized `src/utils/` by extracting `interaction.ts` and `core.ts` logic into `navigation/` and `entry/` subdirectories for better maintainability.
- **API Error Handling**: API methods no longer throw errors for recoverable issues (e.g., invalid pitch format, out-of-bounds selection). They return `ok: false` with an error code.
- **Fail-Soft Export**: `api.export()` now returns an empty string (instead of throwing) on failure or invalid format, setting an error result.
- **Dynamic Audio Loading**: Tone.js is now dynamically imported only when playback is initialized. This reduces the initial bundle size by ~400KB for visual-only use cases. Only the first playback capability check incurs a network request ([Issue #196](https://github.com/joekotvas/RiffScore/issues/196), [PR #197](https://github.com/joekotvas/RiffScore/pull/197)).

### Fixed
- **API Chaining State**: Resolved issue where synchronous API calls used stale React state, ensuring direct access to the `ScoreEngine` during transitions ([Issue #200](https://github.com/joekotvas/RiffScore/issues/200)).
- **Modifier Side Effects**: Fixed bugs where `toggleTie` and `setAccidental` erroneously advanced the cursor ([Issue #202](https://github.com/joekotvas/RiffScore/issues/202)).
- **Cookbook Integration**: Updated all [Cookbook](docs/COOKBOOK.md) examples and tests to be compliant with the advance-cursor model.

## [1.0.0-alpha.6] - 2025-12-31

### Added
- **Embedding Support (Issue #160)**: Added `ui.showBackground` config option (default `true`) and "Lightweight Display Mode" (removed shadows/borders) for cleaner embedding. See [Configuration Guide](docs/CONFIGURATION.md). ([PR #190](https://github.com/joekotvas/RiffScore/pull/190))
- **Score Title Toggle**: `ui.showScoreTitle` config option to show/hide the title input ([Issue #160](https://github.com/joekotvas/RiffScore/issues/160)).
- **Font Loading Animations**: Implemented `useFontLoaded` hook to prevent FOUC by hiding glyphs until Bravura font is ready ([PR #170](https://github.com/joekotvas/RiffScore/pull/170)).
- **Test Suite Optimization**: Successfully implemented and enabled all previously skipped and todo tests. Achieved 100% pass rate with 908 active tests and zero skipped/deferred items.
- **Improved Vertical Navigation Verification**: Added explicit API-level tests for cross-staff ghost cursor transitions.
- **Grand Staff Reliability**: Verified overwrite and navigation behavior on multi-staff scores.

### Changed
- **Tailwind Removal**: Complete migration from Tailwind CSS to Vanilla CSS for zero-dependency styling ([PR #189](https://github.com/joekotvas/RiffScore/pull/189)).
- **Default Theme**: Changed default theme to **Light Mode** (previously Dark) for better initial integration ([Issue #163](https://github.com/joekotvas/RiffScore/issues/163)).
- **Compact Toolbar**: Scaled toolbar to 0.83x and reduced spacing for tighter layout. Default score scale updated to 0.75 ([Issue #160](https://github.com/joekotvas/RiffScore/issues/160)).
- **Pickup Icon**: Replaced "PK" text with a beamed eighth-note couplet icon (pickup measure).
- **UI Polish**: Removed decorative chrome from `ScoreEditor` (`backdrop-filter`, borders) and improved title field interaction (Escape key now cancels editing) ([Issue #160](https://github.com/joekotvas/RiffScore/issues/160)).
- **Pattern Governance**: Established explicit governance for architectural patterns ([PR #179](https://github.com/joekotvas/RiffScore/pull/179)). See [Coding Patterns](docs/CODING_PATTERNS.md).

### Fixed
- **Horizontal Selection**: Fixed bug where horizontal selection extension dropped notes on other staves ([#124](https://github.com/joekotvas/RiffScore/issues/124), [PR #183](https://github.com/joekotvas/RiffScore/pull/183)).
- **TypeScript Compliance**: cleared ~55 outstanding TypeScript errors for a strictly typed, clean build ([PR #176](https://github.com/joekotvas/RiffScore/pull/176)).
- **Theming**: Fixed various dark mode inconsistencies and scoping issues ([PR #171](https://github.com/joekotvas/RiffScore/pull/171), [Issue #164](https://github.com/joekotvas/RiffScore/issues/164)).
- **Title Jump**: Fixed visual layout shift when editing score title ([Issue #160](https://github.com/joekotvas/RiffScore/issues/160)).

### Refactoring
- **Centralized Layout Engine**: Massive refactor consolidating layout logic into a unified engine (Issue #109, [PR #188](https://github.com/joekotvas/RiffScore/pull/188)). See [Layout Engine Docs](docs/LAYOUT_ENGINE.md).
- **Hooks Architecture**: Restructured `src/hooks` with semantic groupings (audio, layout, editor, interaction) ([PR #182](https://github.com/joekotvas/RiffScore/pull/182)).
- **ID Standardization**: Migrated all ID types to strict strings ([PR #177](https://github.com/joekotvas/RiffScore/pull/177)).
- **Melody Data**: Refactored hardcoded melodies to JSON format ([PR #185](https://github.com/joekotvas/RiffScore/pull/185)).

## [1.0.0-alpha.5] - 2025-12-23

### Fixed
- **MusicXML Export Null Safety**: Added null guard for `note.pitch` to handle unpitched notes without crashing ([PR #158](https://github.com/joekotvas/RiffScore/pull/158), [#157](https://github.com/joekotvas/RiffScore/issues/157))
- **Cookbook Test Validation**: Comprehensive fixes to cookbook examples and test coverage ([PR #156](https://github.com/joekotvas/RiffScore/pull/156))

## [1.0.0-alpha.4] - 2025-12-23

### New Features & Enhancements

#### Machine-Addressable API
- **API Type Definitions**: Introduced `MusicEditorAPI` interface with ~50 method signatures, `RiffScoreRegistry`, and `APIEventType` types ([PR #94](https://github.com/joekotvas/RiffScore/pull/94), [#86](https://github.com/joekotvas/RiffScore/issues/86))
- **Registry Pattern**: Added `window.riffScore.get(id)` for external script access to editor instances via `useScoreAPI` hook ([PR #95](https://github.com/joekotvas/RiffScore/pull/95), [#87](https://github.com/joekotvas/RiffScore/issues/87))
- **Event Subscriptions**: `api.on('score'|'selection'|'batch', callback)` for reactive state observation ([PR #114](https://github.com/joekotvas/RiffScore/pull/114), [#90](https://github.com/joekotvas/RiffScore/issues/90))
- **Transaction Batching**: `beginTransaction`/`commitTransaction`/`rollbackTransaction` for atomic operations with single undo steps ([PR #115](https://github.com/joekotvas/RiffScore/pull/115), [#91](https://github.com/joekotvas/RiffScore/issues/91))

#### Selection Engine
- **SelectionEngine**: New synchronous state machine replacing scattered selection logic ([PR #97](https://github.com/joekotvas/RiffScore/pull/97), [#89](https://github.com/joekotvas/RiffScore/issues/89))
- **Selection Commands**: `ClearSelection`, `SelectAllInEvent`, `ToggleNote`, `RangeSelect`, `LassoSelect`, `SetSelection` ([PR #98](https://github.com/joekotvas/RiffScore/pull/98))
- **SelectAll with Progressive Expansion**: Cmd+A cycles through Event→Measure→Staff→Score scopes ([PR #105](https://github.com/joekotvas/RiffScore/pull/105), [#99](https://github.com/joekotvas/RiffScore/issues/99))
- **Vertical Selection**: Slice-based algorithm for Cmd+Shift+Up/Down cross-staff selection ([PR #105](https://github.com/joekotvas/RiffScore/pull/105), [PR #111](https://github.com/joekotvas/RiffScore/pull/111), [#101](https://github.com/joekotvas/RiffScore/issues/101))

#### API Methods Wired
- **Phase 7A**: `loadScore`, `export`, `deleteMeasure`, `deleteSelected`, `setClef`, `setKeySignature`, `setTimeSignature`, `transposeDiatonic`, `setStaffLayout` ([PR #144](https://github.com/joekotvas/RiffScore/pull/144), [#143](https://github.com/joekotvas/RiffScore/issues/143))
- **Phase 7B**: `setBpm`, `setTheme`, `setScale`, `setInputMode`, `setAccidental`, `reset` ([PR #145](https://github.com/joekotvas/RiffScore/pull/145))
- **Phase 7C**: `selectAtQuant`, `addToSelection`, `selectRangeTo`, `selectFullEvents` ([PR #147](https://github.com/joekotvas/RiffScore/pull/147), [#146](https://github.com/joekotvas/RiffScore/issues/146))
- **Phase 7D**: `play`, `pause`, `stop`, `rewind`, `setInstrument` with Tone.js integration ([PR #149](https://github.com/joekotvas/RiffScore/pull/149), [#148](https://github.com/joekotvas/RiffScore/issues/148))
- **Phase 7E**: `setDuration`, `transpose` (ChromaticTransposeCommand), `addMeasure(atIndex)` ([PR #151](https://github.com/joekotvas/RiffScore/pull/151), [#150](https://github.com/joekotvas/RiffScore/issues/150))

#### Clef Support
- **Alto & Tenor Clefs**: Full C-clef support with extensible `CLEF_REFERENCE` pattern, updated MusicXML/ABC exporters ([PR #142](https://github.com/joekotvas/RiffScore/pull/142))

#### Robustness & Observability
- **Input Validation**: Fail-soft validation for `addNote` (pitch), `setBpm` (range), `setDuration` (format), `setInstrument` (registry) ([PR #152](https://github.com/joekotvas/RiffScore/pull/152), [PR #153](https://github.com/joekotvas/RiffScore/pull/153))
- **Batch Events**: `on('batch')` event with `BatchEventPayload` for transaction observability ([PR #152](https://github.com/joekotvas/RiffScore/pull/152))

### Fixed
- **Stale `getScore()` Returns**: API queries now read directly from `ScoreEngine.getState()`, bypassing React's async render cycle ([PR #141](https://github.com/joekotvas/RiffScore/pull/141), [#140](https://github.com/joekotvas/RiffScore/issues/140))
- **Shift+Arrow Gap Resilience**: Selection no longer clears when navigating through ghost cursor gaps ([PR #105](https://github.com/joekotvas/RiffScore/pull/105), [#100](https://github.com/joekotvas/RiffScore/issues/100))
- **Subscription Callback Reliability**: Event callbacks now fire reliably with correct data ([PR #123](https://github.com/joekotvas/RiffScore/pull/123), [#122](https://github.com/joekotvas/RiffScore/issues/122))
- **Lasso Selection Offset**: Fixed offset on pickup measures ([#107](https://github.com/joekotvas/RiffScore/issues/107))
- **TypeScript Errors**: Resolved type errors and ESLint compliance issues ([PR #138](https://github.com/joekotvas/RiffScore/pull/138), [PR #139](https://github.com/joekotvas/RiffScore/pull/139), [#137](https://github.com/joekotvas/RiffScore/issues/137))
- **HitZone Type Safety**: Removed `any` types from HitZone parameter ([#132](https://github.com/joekotvas/RiffScore/issues/132))

### Refactoring
- **API Factory Pattern**: Split `useScoreAPI` into domain-specific factories (`entry.ts`, `navigation.ts`, `selection.ts`, `playback.ts`, etc.) ([PR #120](https://github.com/joekotvas/RiffScore/pull/120))
- **Interaction Modularization**: Extracted `interaction.ts` into navigation modules with facade pattern ([PR #118](https://github.com/joekotvas/RiffScore/pull/118), [#79](https://github.com/joekotvas/RiffScore/issues/79))
- **Entry Utilities Extraction**: Split entry hooks and extracted reusable utilities ([PR #128](https://github.com/joekotvas/RiffScore/pull/128)-[PR #130](https://github.com/joekotvas/RiffScore/pull/130), [#125](https://github.com/joekotvas/RiffScore/issues/125)-[#127](https://github.com/joekotvas/RiffScore/issues/127))
- **Selection Handler Consolidation**: Unified selection dispatch paths, deprecated direct `setSelection` calls ([PR #136](https://github.com/joekotvas/RiffScore/pull/136), [#135](https://github.com/joekotvas/RiffScore/issues/135))

### Documentation
- **7 New Documentation Pages**: [SELECTION.md](docs/SELECTION.md), [API.md](docs/API.md), [COOKBOOK.md](docs/COOKBOOK.md), [LAYOUT_ENGINE.md](docs/LAYOUT_ENGINE.md), [COMMANDS.md](docs/COMMANDS.md), [DATA_MODEL.md](docs/DATA_MODEL.md), [TESTING.md](docs/TESTING.md) ([PR #110](https://github.com/joekotvas/RiffScore/pull/110), [#88](https://github.com/joekotvas/RiffScore/issues/88))
- **8 Architecture Decision Records**:
    - ADR-001: Slice-based vertical selection ([PR #111](https://github.com/joekotvas/RiffScore/pull/111))
    - ADR-002: Event subscriptions observer pattern
    - ADR-003: Transaction batching unit of work
    - ADR-004: API factory pattern
    - ADR-005: Selection dispatch command pattern
    - ADR-006: Synchronous API engine access ([PR #141](https://github.com/joekotvas/RiffScore/pull/141))
    - ADR-007: Open-closed clef reference pattern ([PR #142](https://github.com/joekotvas/RiffScore/pull/142))
    - ADR-008: Observability patterns ([PR #152](https://github.com/joekotvas/RiffScore/pull/152))
- **Copilot Instructions**: Added `.github/copilot-instructions.md` and [QUALITY_CHECK.md](docs/QUALITY_CHECK.md) for LLM coding agents ([PR #104](https://github.com/joekotvas/RiffScore/pull/104), [PR #134](https://github.com/joekotvas/RiffScore/pull/134), [#103](https://github.com/joekotvas/RiffScore/issues/103))

### Testing
- **200+ New Tests**: Comprehensive coverage for SelectionEngine, API methods, validation utilities, and batch events
- **Selection Test Helpers**: Enhanced fixtures and test utilities for selection scenarios ([PR #113](https://github.com/joekotvas/RiffScore/pull/113), [#112](https://github.com/joekotvas/RiffScore/issues/112))
- **API Integration Tests**: Full test coverage for wired API methods ([PR #121](https://github.com/joekotvas/RiffScore/pull/121))

## [1.0.0-alpha.3] - 2025-12-19

### New Features & Enhancements
- **Unified Navigation**: Added seamless vertical navigation (CMD+Up/Down) with chord traversal, boundary cycling, and cross-staff switching ([PR #78](https://github.com/joekotvas/RiffScore/pull/78))
- **Ghost Cursor**: Enhanced ghost cursor behavior with cross-measure navigation and smart duration adjustments ([PR #78](https://github.com/joekotvas/RiffScore/pull/78))
- **Clef Handling**: Implemented `SetClefCommand` for robust single-staff clef changes and refactored staff control menu positioning ([PR #82](https://github.com/joekotvas/RiffScore/pull/82))
- **Visual improvements**: Improved `ClefIcon` rendering (especially for grand staff) and sizing ([PR #82](https://github.com/joekotvas/RiffScore/pull/82))

### Fixed
- **Staff Switching**: Ghost cursor now properly tracks staff context and switches correctly with keyboard commands ([PR #78](https://github.com/joekotvas/RiffScore/pull/78))
- **Clef Switching**: Fixed issue where switching single-staff clefs did not work ([#83](https://github.com/joekotvas/RiffScore/issues/83))
- **UI**: Score title now scales correctly with zoom level ([PR #77](https://github.com/joekotvas/RiffScore/pull/77))
- **Build**: Resolved various build warnings and cleaned up stale test mocks ([#73](https://github.com/joekotvas/RiffScore/issues/73), [#71](https://github.com/joekotvas/RiffScore/issues/71))

### Refactoring
- **Interaction Engine**: Major refactor of `interaction.ts` ([#79](https://github.com/joekotvas/RiffScore/issues/79), [PR #80](https://github.com/joekotvas/RiffScore/pull/80)):
    - Standardized default pitch logic with `getDefaultPitchForClef`
    - DRY extraction of ghost cursor and audio feedback helpers
    - Comprehensive JSDoc and `@tested` annotations
- **Type Safety**: Removed remaining `any` types in `types.ts` and `interaction.ts` for strict type checking ([PR #81](https://github.com/joekotvas/RiffScore/pull/81))

### Documentation
- **README**: Enhanced with status badges, new screenshots, and detailed feature list ([PR #76](https://github.com/joekotvas/RiffScore/pull/76))

## [1.0.0-alpha.2] - 2025-12-15

### Fixed

#### Playback
- **Pause/resume now works correctly** - Pressing pause and then play resumes from the current position instead of restarting from the beginning ([#64](https://github.com/joekotvas/RiffScore/issues/64))

#### Note Entry & Editing
- **Rest entry no longer crashes the app** - Fixed a regression where attempting to enter a rest would cause the application to crash ([#57](https://github.com/joekotvas/RiffScore/issues/57))
- **Browser refresh shortcut no longer triggers rest toggle** - CMD/CTRL+R now correctly refreshes the page without toggling rest mode ([#60](https://github.com/joekotvas/RiffScore/issues/60))
- **Arrow navigation after note entry works correctly** - Left arrow key no longer skips the newly entered note after committing with Enter ([#8](https://github.com/joekotvas/RiffScore/issues/8))

#### Mouse Interaction
- **Vertical note dragging restored** - Dragging notes up/down with the mouse to change pitch now works correctly again ([#9](https://github.com/joekotvas/RiffScore/issues/9))
- **Multi-note drag selection moves all selected notes** - Dragging a selection of notes now moves the entire selection, not just the targeted event ([#49](https://github.com/joekotvas/RiffScore/issues/49))
- **Note pitch clamping during drag** - Dragging notes past the visible staff range no longer allows invalid pitches ([#51](https://github.com/joekotvas/RiffScore/issues/51))

#### Selection
- **Individual note head selection visible again** - Fixed a regression where clicking on a single note head would not display the selection highlight ([#34](https://github.com/joekotvas/RiffScore/issues/34))
- **Shift+Arrow and Shift+Click now work for rests** - Extended range selection now correctly includes rest events ([#33](https://github.com/joekotvas/RiffScore/issues/33))
- **Lasso selection highlights notes during drag** - Notes now visually highlight as the lasso rectangle passes over them ([#32](https://github.com/joekotvas/RiffScore/issues/32))

#### UI & Theming
- **Auto-scroll behavior improved** - Scrolling is now less aggressive, allowing users to review other parts of the score without the viewport jumping back ([#14](https://github.com/joekotvas/RiffScore/issues/14))
- **Dark theme button contrast fixed** - Improved color contrast for accent buttons in dark mode for better accessibility ([#13](https://github.com/joekotvas/RiffScore/issues/13))
- **Footer theme syncs correctly** - Footer no longer stays in light theme when switching back to dark theme ([#3](https://github.com/joekotvas/RiffScore/issues/3))
- **Key signature menu reorganized** - Menu now includes all key signatures in a logical order (circle of fifths) ([#12](https://github.com/joekotvas/RiffScore/issues/12))
- **Help panel shortcuts updated** - Keyboard shortcuts in the help panel now reflect the current keybindings ([#59](https://github.com/joekotvas/RiffScore/issues/59))

### Changed
- **Build artifacts removed from version control** - The `dist/` directory is no longer tracked in Git; it is generated during the build process ([#53](https://github.com/joekotvas/RiffScore/issues/53))

### Documentation
- **Added CHANGELOG.md** - Introduced a changelog following the [Keep a Changelog](https://keepachangelog.com/) format to document all notable changes ([#69](https://github.com/joekotvas/RiffScore/issues/69))
- **Architecture documentation audited and updated** - Comprehensive review and updates to `ARCHITECTURE.md` and `INTERACTION.md` to reflect current codebase structure ([#67](https://github.com/joekotvas/RiffScore/issues/67))
- **File structure documentation corrected** - Updated `ARCHITECTURE.md` to match the current directory layout after repository restructuring ([#4](https://github.com/joekotvas/RiffScore/issues/4))

## [1.0.0-alpha.1]

Initial alpha release with core sheet music editing functionality:

- Grand staff, treble clef, and bass clef configurations
- Note entry via mouse click and keyboard
- Key signature and time signature selection
- Playback with Tone.js
- Undo/redo support
- Theme selection (dark, light, cool, warm)
- SMuFL-compliant engraving with Bravura font
