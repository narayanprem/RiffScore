[← Back to README](../README.md)

# RiffScore Machine-Addressable API Reference

> Programmatic control of the score editor via JavaScript.

> **See also**: [Cookbook](./COOKBOOK.md) • [Configuration](./CONFIGURATION.md) • [Architecture](./ARCHITECTURE.md) • [Coding Patterns](./CODING_PATTERNS.md)

**Version:** 1.0.0-alpha.17  
**Access:**
-   **React**: `const ref = useRef<MusicEditorAPI>(null)`
-   **Global**: `window.riffScore.get('my-score-id')` or `window.riffScore.active`

---

## Implementation Status

> [!NOTE]
> Methods marked ✅ are **ready to use**. Methods marked ⏳ are **pending implementation** and will return `this` (no-op) or throw for queries.

---

## Design Philosophy

| Principle | Description |
| :--- | :--- |
| **Intent-Based** | Methods describe *what* to do, not *how*. |
| **Fluent/Chainable** | All mutation/navigation methods return `this`. |
| **Synchronous** | State updates are immediate; React render is decoupled. |
| **Multi-Instance** | Registry supports multiple editors on one page. |
| **Fail-Safe** | Invalid inputs are no-ops or clamped to valid ranges. Returns `Result` object. |

---

## Internal Architecture

The API is implemented using a **factory pattern** with 14 domain-specific modules:

```
src/hooks/api/
├── index.ts        # Barrel exports
├── types.ts        # APIContext interface
├── navigation.ts   # move, jump, select, selectById
├── selection.ts    # selectAll, extend*, selectFullEvents
├── entry.ts        # addNote, addRest, addTone
├── modification.ts # setPitch, transpose, structure
├── replacement.ts  # replaceMeasures
├── history.ts      # undo, redo, transactions
├── playback.ts     # play, pause, stop
├── io.ts           # loadScore, reset, export, import
├── events.ts       # on() subscription wrapper
├── chords.ts       # addChord, updateChord, removeChord, selectChord
├── layout.ts       # getViewMode, setViewMode, toggleViewMode, getLayoutConfig
└── metadata.ts     # getMetadata, setMetadata, getTitle, setTitle, etc.
```

Each factory receives an `APIContext` containing refs and dispatch functions, then returns methods bound to `this` via `ThisType<MusicEditorAPI>` for fluent chaining.

### Method Status Tags

All methods in `src/api.types.ts` are annotated with `@status` JSDoc tags:
- `@status implemented` — Ready to use
- `@status stub` — Returns `this` (no-op), tracked in [Issue #119](https://github.com/joekotvas/RiffScore/issues/119)
- `@status partial` — Partially implemented (some arguments or code paths work, others are no-ops or throw)

---

## 1. Global Registry ✅

### `window.riffScore.get(id)` ✅
| Argument | Type | Required | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Yes | Must match `<RiffScore id="..." />` prop. |

**Returns:** `MusicEditorAPI | undefined`

### `window.riffScore.active` ✅
The most recently focused or mounted instance.

**Returns:** `MusicEditorAPI | null`

---

## Indexing Convention

> **All indices are 0-based.** Use `select(0)` for the first measure, `select(1)` for the second, etc.

For user-facing display, use `toDisplayMeasureNumber()` from `@/utils/measureIndex`.

---

## 2. Navigation

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `move` | `move(direction)` | ✅ | Navigate in any direction (left/right/up/down). |
| `jump` | `jump(target)` | ✅ | `'start-score'`, `'end-score'`, `'start-measure'`, `'end-measure'`. |
| `select` | `select(measureIndex, staffIndex?, eventIndex?, noteIndex?)` | ✅ | Absolute targeting (0-based indices). |
| `selectAtQuant` | `selectAtQuant(measureIndex, quant, staffIndex?)` | ✅ | Target by rhythmic position. |
| `selectById` | `selectById(eventId, noteId?)` | ✅ | Target by internal IDs. |

---

## 3. Selection (Multi-Select)

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `addToSelection` | `addToSelection(measureIndex, staffIndex, eventIndex, noteIndex?)` | ✅ | Cmd+Click toggle behavior. |
| `selectRangeTo` | `selectRangeTo(measureIndex, staffIndex, eventIndex, noteIndex?)` | ✅ | Shift+Click range from anchor. |
| `selectAll` | `selectAll(scope)` | ✅ | `'score'`, `'measure'`, `'staff'`, `'event'`. |
| `selectEvent` | `selectEvent(measureIndex?, staffIndex?, eventIndex?)` | ✅ | Select all notes in chord. |
| `deselectAll` | `deselectAll()` | ✅ | Clear selection. |
| `selectFullEvents` | `selectFullEvents()` | ✅ | Fill partial chord selections. |
| `extendSelectionUp` | `extendSelectionUp()` | ✅ | Vertical extend toward treble. |
| `extendSelectionDown` | `extendSelectionDown()` | ✅ | Vertical extend toward bass. |
| `extendSelectionAllStaves` | `extendSelectionAllStaves()` | ✅ | Vertical extend to all staves. |

---

## 4. Entry (Create)

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `addNote` | `addNote(pitch, duration?, dotted?, options?)` | ✅ | Append note at cursor; auto-advances. `options.mode`: `'overwrite' \| 'insert'`. An unknown `duration` is refused with `INVALID_DURATION` and nothing changes (see [note values](#note-values)). |
| `addRest` | `addRest(duration?, dotted?, options?)` | ✅ | Append rest at cursor. `options.mode`: `'overwrite' \| 'insert'`. Refuses an unknown `duration` the same way. |
| `addTone` | `addTone(pitch)` | ✅ | Stack pitch onto existing chord. |
| `makeTuplet` | `makeTuplet(numNotes, inSpaceOf)` | ✅ | Convert selection to tuplet. |
| `unmakeTuplet` | `unmakeTuplet()` | ✅ | Remove tuplet grouping. |
| `toggleTie` | `toggleTie()` | ✅ | Toggle tie to next note. |
| `setTie` | `setTie(boolean)` | ✅ | Explicit tie setting. |
| `setInputMode` | `setInputMode('note' \| 'rest')` | ✅ | Set entry mode (UI state). |
| `setEntry` | `setEntry({ duration?, dotted?, accidental? })` | ✅ | Set the length and the dot of the next note entered by click, Enter or MIDI, and the accidental of the next clicked one (UI state); a field left out stays. The score and the selection never change, even with notes selected. `addNote` and `addRest` take their own arguments instead. `accidental` is `'sharp'`, `'flat'`, `'natural'` or `null` (the key signature decides). It stays until it is set again or a note is selected: a selected note sets it to its own sharp or flat, or to `null`, and again at each change of the score, so call `setEntry` after `deselectAll()`. A ghost already shown takes it; one that the arrow keys make or move later, and a MIDI key, have a pitch of their own. Refuses an unknown `duration`, and a `dotted` that is not a boolean, with `INVALID_DURATION`, and an unknown `accidental` with `INVALID_PITCH`. |

### Note values

`addNote`, `addRest`, `setEntry`, `setDuration` and `updateEvent({ duration })` share one vocabulary. The score always stores the canonical name; shorthand is accepted and normalized, and case and surrounding spaces are ignored. Anything else is refused with `INVALID_DURATION` before the score, the selection or the history is touched.

| Canonical | Also accepted |
| :--- | :--- |
| `whole` | `w`, `1n` |
| `half` | `h`, `2n` |
| `quarter` | `q`, `4n` |
| `eighth` | `8n`, `8th` |
| `sixteenth` | `16n`, `16th` |
| `thirtysecond` | `32n`, `32nd` |
| `sixtyfourth` | `64n`, `64th` |

A value entered where it does not fit the bar is split at the barline and tied, at its full length. The one exception is a split that would leave a part shorter than a sixty-fourth note (a dotted sixty-fourth across a barline): that entry is refused.

---

## 5. Modification (Update)

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `setPitch` | `setPitch(pitch)` | ✅ | Update selected note(s). |
| `setDuration` | `setDuration(duration, dotted?)` | ✅ | Update selected event(s). Takes the same [note values](#note-values) as the entry methods. |
| `setAccidental` | `setAccidental(type)` | ✅ | `'sharp'`, `'flat'`, `'natural'`, `null`. |
| `toggleAccidental` | `toggleAccidental()` | ✅ | Cycle accidental. |
| `transpose` | `transpose(semitones)` | ✅ | Chromatic transposition. |
| `transposeDiatonic` | `transposeDiatonic(steps)` | ✅ | Visual/diatonic transposition. |
| `setAccidentalDisplay` | `setAccidentalDisplay(policy)` | ✅ | Display policy for selected note(s): `'auto' \| 'show' \| 'hide' \| 'courtesy'`. Orthogonal to sounding pitch. |
| `updateEvent` | `updateEvent(props)` | ✅ | Generic escape hatch. A `duration` in `props` goes through the same check as `setDuration`'s (see [note values](#note-values)), and props that would leave an event the editor cannot hold are refused with `INVALID_EVENT` (see [malformed scores](#malformed-scores)). |

---

## 6. Structure

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `addMeasure` | `addMeasure(atIndex?)` | ✅ | Add measure at index (default: end). |
| `deleteMeasure` | `deleteMeasure(measureIndex?)` | ✅ | Delete measure (default: selected). |
| `deleteSelected` | `deleteSelected()` | ✅ | Smart delete. |
| `setKeySignature` | `setKeySignature(key)` | ✅ | Change key signature. |
| `setTimeSignature` | `setTimeSignature(sig, options?)` | ✅ | Change time signature. `{ symbol: true }` writes it as its sign: C for `'4/4'`, cut C for `'2/2'` (other meters have none and stay in numbers). Without it the meter is written in numbers, so any other call drops the sign. |
| `setMeasurePickup` | `setMeasurePickup(isPickup)` | ✅ | Toggle pickup measure. |
| `setRepeatSign` | `setRepeatSign(type, measureIndex?, times?)` | ✅ | Put a `'start'` (`\|:`) or `'end'` (`:\|`) repeat sign on a measure, or change the play count of the one there. See [Repeats and endings](#repeats-and-endings). |
| `removeRepeatSign` | `removeRepeatSign(type, measureIndex?)` | ✅ | Take a repeat sign off a measure. |
| `setEnding` | `setEnding(numbers, startMeasureIndex?, endMeasureIndex?)` | ✅ | Put an ending (volta) bracket over a run of measures, in place of any it overlaps. |
| `removeEnding` | `removeEnding(measureIndex?)` | ✅ | Remove the ending that covers a measure. |
| `replaceMeasures` | `replaceMeasures({ staffIndex, measureIndex, measures, baseRevision? })` | ✅ | Replace whole measures on one staff as one undoable step, or refuse and change nothing. See [Replacing measures](#replacing-measures). |

### Repeats and endings

```javascript
// |: 0 1 2 |1., 2. 3 :| 3 times |3. 4 |
api.setRepeatSign('start', 0);
api.setRepeatSign('end', 3, 3); // played three times in all
api.setEnding([1, 2], 3);
api.setEnding([3], 4);
```

Measure indices are zero-based and inclusive. Without one, the methods act on the selected measures: a start repeat goes on the first of them, an end repeat on the last, and an ending covers them all. An end repeat with no start before it goes back to the measure after the previous end repeat, or to the beginning.

The play count is a whole number from 2 to 99, and so are the numbers of an ending from 1 up; anything else is refused with `INVALID_REPEAT`. A measure that does not exist is refused with `INVALID_MEASURE_INDEX`. A call that would change nothing succeeds without adding an undo step.

Signs and endings stay on their music when measures are added or removed, and when a new time signature re-bars the score.

### Replacing measures

`replaceMeasures` is the way to put music prepared outside the editor into the score: a generated accompaniment, a transformed passage, the result of an analysis that ran in a worker.

```javascript
const score = api.getScore();
const baseRevision = api.getRevision(); // read together with the score

const measures = await prepareLeftHand(score); // your code; may take a while

api.replaceMeasures({ staffIndex: 1, measureIndex: 0, measures, baseRevision });
if (!api.ok) {
  // e.g. STALE_REVISION: the user edited the score meanwhile. Prepare again.
}
api.undo(); // the previous measures are back, in one step
```

`measures[n]` replaces the measure at `measureIndex + n`. Each one is a complete `Measure`; supply every id. The call is all or nothing: on any refusal the score, the selection and the undo/redo history are exactly as they were.

| Code | Refused because |
| :--- | :--- |
| `STALE_REVISION` | `baseRevision` was given and the score has changed since. `details` has both numbers. |
| `INVALID_STAFF` | `staffIndex` does not name a staff. |
| `INVALID_MEASURE_INDEX` | The measures to replace are not all in the staff, or `measures` is empty. |
| `INVALID_MEASURE_CONTENT` | A measure is malformed, over-full, holds an incomplete tuplet, changes its pickup flag, or reuses an id (measure ids within the staff, event ids anywhere in the score). `details.errors` lists every problem as `{ staffIndex, measureIndex, reason }`. |
| `CHANGE_REFUSED` | An edit policy active for the calling interaction refused the change. |

Other staves, the chord track and the measure count are never touched. If chord recognition is enabled, symbols are re-derived from the recognized staff as after any other edit. A selection inside the replaced measures is cleared before the call returns. Inside a transaction the replacement joins that transaction's undo step. See [ADR 021](./adr/021-revision-checked-measure-replacement.md).

---

## 7. Configuration

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `setClef` | `setClef(clef)` | ✅ | `'treble'`, `'bass'`, `'alto'`, `'tenor'`, `'grand'`. |
| `setScoreTitle` | `setScoreTitle(title)` | ✅ | Update title. |
| `setBpm` | `setBpm(number)` | ✅ | Set the score tempo. The toolbar tempo follows it (see [Tempo](./CONFIGURATION.md#tempo)). |
| `setTheme` | `setTheme(theme)` | ✅ | `'LIGHT'`, `'DARK'`, `'WARM'`, `'COOL'`. |
| `setScale` | `setScale(number)` | ✅ | Zoom factor. |
| `setStaffLayout` | `setStaffLayout(type)` | ✅ | `'grand'`, `'single'`. |

---

## 8. Lifecycle & IO

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `loadScore` | `loadScore(score)` | ✅ | Load a `Score` object. A score without `layout` keeps the current layout configuration (view mode, page size, margins, …); a score that carries `layout` replaces it, and fields its `layout` leaves out stay as the editor has them. A score the editor cannot hold is refused with `INVALID_SCORE` and nothing changes (see [malformed scores](#malformed-scores)). |
| `reset` | `reset(template?, measures?)` | ✅ | Reset to blank score/template. |
| `export` | `export(format)` | ✅ | Returns string (empty on error). `'json' \| 'abc' \| 'musicxml'`. Chord symbols are written wherever a staff starts a note or rest on their beat, not only on the top staff; MusicXML also carries one inside a held note. A symbol that cannot be written in ABC or MusicXML (in ABC, no staff starts on its beat; in MusicXML, no note or rest is there; a later symbol shares its beat, MusicXML has no way to name it, or it holds a double quote, which ABC cannot write) is left out: the export succeeds with `EXPORT_WARNINGS` and names each one in `details.warnings`. |
| `import` | `import(format, content)` | ✅ | Replace the score (undoable): `'abc'` (ABC notation — see [ABC Import](./ABC_IMPORT.md)), `'musicxml'` (text, or the `ArrayBuffer` / `Uint8Array` of a `.musicxml` or compressed `.mxl` file — see [MusicXML Import](./MUSICXML_IMPORT.md)) or `'json'` (what `export('json')` writes). Reports `IMPORT_WARNINGS` with `details.warnings` when parts of the input cannot be represented; `IMPORT_FAILED` leaves the score untouched. |

### Malformed scores

`loadScore`, `import`, `config.score` and `ScoreProvider initialScore` check a score's shape before they use it; for ABC and MusicXML it is the score the parser built that is checked. The rule is the same for every field: a score is refused whole when the editor could not draw or export it, and accepted when it can. Refused are:

- `staves`, `measures`, `events` or `notes` that are not arrays, or an entry in one that is not an object;
- an event whose `duration` is not a canonical [note value](#note-values), an event with no notes that is not a rest, or a half-described `tuplet`;
- a note whose `pitch` is neither `null` nor a string;
- a `title`, `keySignature`, `clef` or metadata field that is not a string, a `bpm` that is not a number, or a `timeSymbol` that is not a boolean;
- a `timeSignature` with no `/` in it (other than `"none"` or an empty string), or one longer than sixty-four whole notes to the bar;
- a `layout` that names a page size or margin preset that does not exist, or a `staffSize` that is not a number above zero (fields a layout leaves out stay as the editor has them, or come from the defaults when the editor starts from the score);
- a `chordTrack` entry without a numeric position, or without a `measure` in a score stamped with the current `schemaVersion`;
- a key, clef or chord symbol named after a property every object has (`constructor`, `__proto__`).

The reason names the place, for example `staves[0].measures[2].events[1] duration "banana" is not a note value`.

A refusal changes nothing: the score, the selection and the undo history are as they were. As `config.score`, what is sound is kept, field by field: a title, meter, key, tempo or chord track that cannot be held reads as the default and the rest stands; staves that cannot be held give way to the template's. As `ScoreProvider initialScore` the score is set aside for an empty one. Both say so with a console warning.

Musical problems in a well-formed score are a different matter. An over-full bar, an incomplete tuplet, staves of different lengths or a pitch that names no note (`"H4"`, `"C"` with no octave) still load, so that they can be fixed, and are reported as `SCORE_VALIDATION_WARNINGS` (or as import warnings). Such a pitch is drawn and exported as a stand-in. A meter that has a `/` but cannot be read is counted as 4/4. Ids are not required for a score to load.

`updateEvent` holds to the same shape: props that would leave the selected event without notes, with a half-described tuplet or with a pitch that is not a string are refused with `INVALID_EVENT`.

---

## 9. Playback

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `play` | `play(startMeasure?, startQuant?)` | ✅ | Start/resume playback (async). |
| `pause` | `pause()` | ✅ | Pause (retains position). |
| `stop` | `stop()` | ✅ | Stop and reset to beginning. |
| `seek` | `seek(measureIndex, quant?)` | ✅ | Pause and position the transport; chain `play()` to resume. |
| `getPlaybackState` | `getPlaybackState()` | ✅ | Synchronous `{ isPlaying, measureIndex, quant, duration, pass }` snapshot. |
| `rewind` | `rewind(measureNum?)` | ✅ | Jump playback position. |
| `setInstrument` | `setInstrument(instrumentId)` | ✅ | `'bright'`, `'mellow'`, `'organ'`, `'piano'`. |

API playback, toolbar controls and `renderControls` use one per-view transport and instrument. `play()` resumes; `play(measure)` starts at quant zero in that measure. Indices are zero-based and quants use 64 per whole note. Negative/nonfinite positions fail softly with `INVALID_PLAYBACK_POSITION`, and `play()` with `AUDIO_DISABLED` while `interaction.enableAudio` is `false`. Call playback from a user gesture to unlock browser audio.

Repeats and endings are played out. Positions name measures as they are written, and `pass` says which time through a repeated section is sounding, counted from 1. `play()` resumes on the pass that was paused; `play(measure)` and `seek(measure)` mean the first time the measure is played.

`api.on('playback', listener)` emits `PlaybackState` updates; its returned function unsubscribes. Positions can be `null` when no cursor is active, and `duration` is seconds until the next onset. These are musical onset/transport updates, not a continuous audio-clock stream. A seek pauses and updates synchronous queries immediately; React subscriptions publish after rendering.

The toolbar/custom-control BPM is a practice override shared by API playback. `api.setBpm()` changes the document BPM and clears a differing practice override. Audio scheduling remains shared across views: starting another view replaces the current audio; stopping or unmounting an idle view does not stop someone else's playback.

---

## 10. Data (Queries)

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `getScore` | `getScore()` | ✅ | Read-only score state. |
| `getRevision` | `getRevision()` | ✅ | Document revision: a number that advances on every score change (edit, undo, redo, load) and never goes back. Local to the editor instance; not saved. Pass it to `replaceMeasures` as `baseRevision`. |
| `getConfig` | `getConfig()` | ✅ | Current config. |
| `getSelection` | `getSelection()` | ✅ | Current selection state. |

---

## 11. Chord Symbols ✅

### CRUD

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `addChord` | `addChord(position, symbol)` | ✅ | Add chord symbol at `{ measure, quant }`: over a note or rest of some staff, on its start or inside it (`INVALID_POSITION` otherwise). |
| `updateChord` | `updateChord(chordId, symbol)` | ✅ | Update an existing chord symbol. Both methods read many [spellings](./DATA_MODEL.md#input-formats) and store the canonical one. |
| `removeChord` | `removeChord(chordId)` | ✅ | Remove a chord symbol. |
| `getChords` | `getChords()` | ✅ | Get all chords sorted by position ascending. |
| `getChord` | `getChord(chordId)` | ✅ | Get a specific chord by ID. |
| `getChordAt` | `getChordAt(position)` | ✅ | Get the chord at `{ measure, quant }` (or `null`). |
| `getValidChordPositions` | `getValidChordPositions()` | ✅ | `Map<measure, Set<quant>>` of the positions the editor offers: every start of a note or rest. |

### Selection

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `selectChord` | `selectChord(chordId)` | ✅ | Select a chord by ID. |
| `selectChordAt` | `selectChordAt(position)` | ✅ | Select the chord at `{ measure, quant }`. |
| `deselectChord` | `deselectChord()` | ✅ | Deselect the currently selected chord. |
| `deleteSelectedChord` | `deleteSelectedChord()` | ✅ | Remove the currently selected chord. |
| `getSelectedChord` | `getSelectedChord()` | ✅ | Get the currently selected chord. |
| `hasChordSelection` | `hasChordSelection()` | ✅ | Check if a chord is selected. |

### Focus

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `focusChordTrack` | `focusChordTrack()` | ✅ | Move focus into the chord track for keyboard editing. |
| `blurChordTrack` | `blurChordTrack(options?)` | ✅ | Leave the chord track. `options.selectNoteAtQuant`: re-select the note under the chord. |
| `isChordTrackFocused` | `isChordTrackFocused()` | ✅ | Whether the chord track currently has focus. |

### Navigation

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `selectNextChord` | `selectNextChord()` | ✅ | Select the next chord in sequence. |
| `selectPrevChord` | `selectPrevChord()` | ✅ | Select the previous chord. |
| `selectFirstChord` | `selectFirstChord()` | ✅ | Select the first chord in the score. |
| `selectLastChord` | `selectLastChord()` | ✅ | Select the last chord in the score. |

### Configuration

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `setChordDisplay` | `setChordDisplay(config)` | ⏳ | Returns `NOT_IMPLEMENTED`; update `config.chord.display` props. |
| `setChordPlayback` | `setChordPlayback(config)` | ⏳ | Returns `NOT_IMPLEMENTED`; update `config.chord.playback` props. |
| `getChordDisplay` | `getChordDisplay()` | ✅ | Get current chord display config. |
| `getChordPlayback` | `getChordPlayback()` | ✅ | Get current chord playback config. |

---

## 12. Layout & View Mode ✅

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `getViewMode` | `getViewMode()` | ✅ | Get current view mode (`'scroll'` or `'page'`). |
| `setViewMode` | `setViewMode(mode)` | ✅ | Set view mode. |
| `toggleViewMode` | `toggleViewMode()` | ✅ | Toggle between scroll and page view. |
| `getLayoutConfig` | `getLayoutConfig()` | ✅ | Get current layout configuration. |
| `setLayoutConfig` | `setLayoutConfig(config)` | ✅ | Update layout configuration (partial merge). |
| `resetLayoutConfig` | `resetLayoutConfig()` | ✅ | Reset layout configuration to defaults. |

### LayoutConfig Properties

```typescript
interface LayoutConfig {
  pageSize: 'letter' | 'a4';           // Page dimensions
  margins: 'narrow' | 'normal' | 'wide'; // Margin preset
  staffSize: number;                    // 50-150 (percentage)
  systemSpacing: 'compact' | 'normal' | 'relaxed'; // Gap between systems in page view
  viewMode: 'scroll' | 'page';
}
```

---

## 13. Metadata ✅

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `getMetadata` | `getMetadata()` | ✅ | Get complete score metadata. |
| `setMetadata` | `setMetadata(metadata)` | ✅ | Update metadata (partial merge). |
| `getTitle` | `getTitle()` | ✅ | Get score title. |
| `setTitle` | `setTitle(title)` | ✅ | Set score title. |
| `getComposer` | `getComposer()` | ✅ | Get composer name. |
| `setComposer` | `setComposer(composer)` | ✅ | Set composer name. |
| `getLyricist` | `getLyricist()` | ✅ | Get lyricist name. |
| `setLyricist` | `setLyricist(lyricist)` | ✅ | Set lyricist name. |
| `getCopyright` | `getCopyright()` | ✅ | Get copyright notice. |
| `setCopyright` | `setCopyright(copyright)` | ✅ | Set copyright notice. |
| `selectFirstElement` | `selectFirstElement()` | ✅ | Select first note (for Tab from metadata). |
| `selectLastElement` | `selectLastElement()` | ✅ | Select last note (for Shift+Tab from metadata). |

### ScoreMetadata Properties

```typescript
interface ScoreMetadata {
  title?: string;      // Required for Score Setup save
  composer?: string;   // Optional
  lyricist?: string;   // Optional
  copyright?: string;  // Appears on page 1 footer
}
```

---

## 14. History & Clipboard

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `undo` | `undo()` | ✅ | Undo last mutation. |
| `redo` | `redo()` | ✅ | Redo last undone. |
| `beginTransaction` | `beginTransaction()` | ✅ | Start batch (single undo step). |
| `commitTransaction` | `commitTransaction(label?)` | ✅ | End batch; `label` is delivered on the `'batch'` event (default `'Batch Action'`). |
| `rollbackTransaction` | `rollbackTransaction()` | ✅ | Abort batch and revert changes. |
| `copy` | `copy()` | ⏳ | Copy selection. |
| `cut` | `cut()` | ⏳ | Cut selection. |
| `paste` | `paste()` | ⏳ | Paste at cursor. |

---

## 15. Batch & Feedback

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `collect` | `collect(callback)` | ✅ | Execute batch and aggregate results. |
| `result` | `get result()` | ✅ | Get result of last operation (`{ ok, status, method, message, timestamp, code?, details? }`). |
| `ok` | `get ok()` | ✅ | Helper check for `result.ok`. |
| `hasError` | `get hasError()` | ✅ | Sticky flag if *any* error occurred since clear. |
| `clearStatus` | `clearStatus()` | ✅ | Reset sticky `hasError` flag. |
| `debug` | `debug(enabled)` | ✅ | Enable or disable verbose batch/debug output for development. |

---

## 16. Events & Subscriptions

| Method | Signature | Status | Description |
| :--- | :--- | :--- | :--- |
| `on` | `on(event, callback)` | ✅ | Subscribe to state changes. |

### Event Types
- `'score'` — Score mutations
- `'selection'` — Selection changes
- `'playback'` — Play/pause state (Pending)
- `'batch'` — Batch transaction commit. Payload (`BatchEventPayload`): `{ type: 'batch', label?: string, timestamp: number, commands: { type: string, summary?: string }[], affectedMeasures: number[] }`. `label` is the value passed to `commitTransaction(label)` (default `'Batch Action'`); `affectedMeasures` is currently always empty (reserved). Dragging notes to another pitch is a transaction too, labelled `'Drag Pitch'`.
- `'operation'` — Any API method call (Payload: `Result`)
- `'error'` — Any API error (Payload: `Result`)

**Returns:** `() => void` — Unsubscribe function.

### Callback Timing

> [!IMPORTANT]
> Callbacks fire **after React processes state updates** (via `useEffect`), not synchronously.
> This ensures callbacks receive **guaranteed-fresh data**.

In tests, use `waitFor()` from `@testing-library/react`:
```javascript
await waitFor(() => {
  expect(callback).toHaveBeenCalled();
});
```

---

## 17. Error Handling

API methods implement a **Fail-Soft** pattern. They never throw errors (except for critical system failures).

### Structured Feedback
Every method updates the internal `result` state:
- **`ok`**: `true` / `false`
- **`code`**: string error code (e.g., `'INVALID_PITCH'`)
- **`message`**: Human-readable description
- **`details`**: Optional context object

### Sticky Error State
The `hasError` flag is "sticky"—it remains `true` if *any* operation in a chain fails, until explicitly cleared.

```javascript
api.addNote('Bad').addNote('Good');
console.log(api.hasError); // true (from first op)
api.clearStatus();
```

| Scenario | Behavior |
| :--- | :--- |
| Invalid `measureNum` | Clamped to valid range. |
| Invalid `pitch` format, or an unknown `accidental` in `setEntry` | `ok: false`, `code: 'INVALID_PITCH'`. |
| Unknown note value in `addNote` / `addRest` / `setEntry` / `setDuration` / `updateEvent` | `ok: false`, `code: 'INVALID_DURATION'`; nothing changes. |
| `updateEvent` props that would leave an event the editor cannot hold | `ok: false`, `code: 'INVALID_EVENT'`; nothing changes. |
| Chord symbol the parser cannot hold, in `addChord` / `updateChord` | `ok: false`, `code: 'CHORD_INVALID_ROOT'`, `'CHORD_INVALID_QUALITY'` or `'CHORD_INVALID_BASS'`; nothing changes. |
| Malformed score in `loadScore` | `ok: false`, `code: 'INVALID_SCORE'`, the reason in `message` and `details.error`; nothing changes. |
| Malformed score in `import(…)`, in any format | `ok: false`, `code: 'IMPORT_FAILED'`; nothing changes. |
| Chord symbol an ABC / MusicXML export cannot write | `ok: true`, `status: 'warning'`, `code: 'EXPORT_WARNINGS'`; `details.warnings` names each one. |
| `play` while `interaction.enableAudio` is `false` | `ok: false`, `code: 'AUDIO_DISABLED'`; Tone.js is not loaded. |
| `export` unknown format | `ok: false`, `code: 'NOT_IMPLEMENTED'`; returns `''`. |

---

## 18. Usage Examples

### Linear Entry ✅
```javascript
api.select(0).addNote('C4').addNote('D4').addNote('E4');
```

### Build Chord ✅
```javascript
api.select(0).addNote('C4').move('left').addTone('E4').addTone('G4');
```

### Query State ✅
```javascript
const score = api.getScore();
const selection = api.getSelection();
console.log(score.title);
```

### Export JSON ✅
```javascript
const json = api.export('json');
localStorage.setItem('score', json);
```

### Batch with Transaction ✅
```javascript
api.beginTransaction();
for (let i = 0; i < 16; i++) {
  api.addNote(`C${(i % 3) + 4}`, 'sixteenth');
}
api.commitTransaction('Insert 16th Run');
```

### Reactive Integration ✅
```javascript
const unsub = api.on('score', (newScore) => {
  backend.save(newScore);
});
```

---

[← Back to README](../README.md)


## Runtime interaction configuration (alpha.18)

- `getInteractionConfig()` returns a defensive copy of this editor's effective interaction settings.
- `setInteractionConfig(partial)` merges validated boolean overrides and returns the API for chaining.
- `resetInteractionConfig()` clears overrides and restores the latest configuration props.

The settings are `isEnabled`, `enableKeyboard`, `enablePlayback`, `enableAudio`, `enableMidi`, `allowEventInsertion`, `allowDurationChanges`, and `allowEventDeletion`. Invalid keys/values produce structured feedback. Overrides are instance-local, apply synchronously to API reads, and update the mounted UI without resetting score/history. They constrain user interaction, not host API mutations; `enableAudio: false` also refuses `play()`. See [Configuration](./CONFIGURATION.md#editing-permissions).

Horizontal navigation now carries the current staff, clef, meter and entry duration into ghost creation. `export()` reads the authoritative engine immediately, including mutations earlier in the same API chain.

Retained API references read the current merged configuration through `getConfig()`, `getChordDisplay()` and `getChordPlayback()` after React updates. Presentation updates preserve score/history. With `RiffScoreSession`, APIs address the shared full document; permissions and playback remain view-local. See [configuration](./CONFIGURATION.md) for session and overlay contracts.

### React API handles (alpha.19 candidate)

Pass `apiRef` to `RiffScore` to receive the same instance-local API without looking up an ID in `window.riffScore`:

```tsx
const apiRef = useRef<MusicEditorAPI>(null);
<RiffScore apiRef={apiRef} />
// In a host event handler:
apiRef.current?.select(0).setPitch('D4');
```

Object and callback refs follow React mount/unmount semantics, including StrictMode cleanup. The ref is cleared when that view unmounts. Presentation-only updates retain the API, document and history. Custom controls receive `playbackState` and `playbackEnabled`; their `seek()` updates the synchronous transport position consumed by `play()` in the same event handler. See [presentation composition](CONFIGURATION.md#presentation-composition-alpha19-candidate).
