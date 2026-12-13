[← Back to README](../README.md) • [Architecture](./ARCHITECTURE.md)

# RiffScore Data Model

> Deep dive into the Score schema, quant system, and data structures.

> **See also**: [Architecture](./ARCHITECTURE.md) • [Commands](./COMMANDS.md) • [Selection Model](./SELECTION.md) • [Coding Patterns](./CODING_PATTERNS.md)

---

## 1. Score Structure

```typescript
Score {
  schemaVersion?: number      // Persisted schema version; stamped by migrateScore (current SCHEMA_VERSION = 2)
  title: string
  timeSignature: string       // "4/4", "3/4", "6/8"
  timeSymbol?: boolean        // Write the meter as its sign: C for "4/4", cut C for "2/2"
  keySignature: string        // "C", "G", "F#", "Bb"
  bpm?: number                // Quarter notes per minute; absent when the music names no tempo
  staves: Staff[]
  chordTrack?: ChordSymbol[]  // Sorted by position ascending
  repeatSigns?: RepeatSign[]  // Sorted by measure; at most one start and one end on a measure
  endings?: Ending[]          // Sorted by measure; they do not overlap
  metadata?: ScoreMetadata    // Title/composer/lyricist/copyright for display & export
  layout?: LayoutConfig       // Page/system layout configuration
}
```

> **Schema versioning:** `SCHEMA_VERSION` is currently **2**. `migrateScore` upgrades
> older scores on load (e.g. key-signature canonicalization and `note.accidental`
> reconciliation) and stamps the current version. Scores without `schemaVersion` are
> treated as legacy (pre-versioning) and migrated.

### Time Symbol

`timeSymbol: true` draws and exports the meter as a sign instead of in numbers. `timeSignature`
still says `"4/4"` or `"2/2"`, so whatever reads the meter (capacity, beaming, playback) needs to
know nothing about the sign. A meter that has no sign is written in numbers, with or without it.

---

## 2. Staff

```typescript
Staff {
  id: string
  clef: 'treble' | 'bass' | 'alto' | 'tenor' | 'grand'
  keySignature: string        // Can override score-level
  measures: Measure[]
}
```

### Grand Staff

A grand staff contains two staves (treble + bass) visually connected by a brace. In the data model, `clef: 'grand'` indicates this layout.

---

## 3. Measure

```typescript
Measure {
  id: string
  isPickup?: boolean          // Shorter than the meter on purpose: an upbeat, or part of a cut bar
  events: ScoreEvent[]
}
```

### Pickup Measures

A pickup measure (`isPickup: true`) precedes the first full measure. It may have fewer beats than the time signature indicates. The parts of a bar that a repeat sign cuts in two carry the same flag (see [§5b](#5b-repeats-and-endings)).

---

## 4. ScoreEvent

The fundamental rhythmic unit:

```typescript
ScoreEvent {
  id: string
  duration: string            // "whole", "half", "quarter", etc.
  dotted: boolean             // Adds 50% duration
  notes: Note[]               // Multiple notes = chord; one pitchless note for a rest
  isRest?: boolean            // Rest vs notes
  chord?: string | null       // Per-event chord symbol (distinct from Score.chordTrack)
  tuplet?: { ratio, groupSize, position, baseDuration?, id? }  // Inline tuplet grouping (see §7)
}
```

### Duration Names

| Name | Quants | Musical Value |
|------|--------|---------------|
| `whole` | 64 | 4 beats |
| `half` | 32 | 2 beats |
| `quarter` | 16 | 1 beat |
| `eighth` | 8 | 1/2 beat |
| `sixteenth` | 4 | 1/4 beat |
| `thirtysecond` | 2 | 1/8 beat |
| `sixtyfourth` | 1 | 1/16 beat |

### Dotted Values

A dot adds 50% duration:
- Dotted quarter = 16 + 8 = 24 quants
- Dotted half = 32 + 16 = 48 quants

---

## 5. Note

```typescript
Note {
  id: string
  pitch: string | null        // "C4", "F#5", "Bb3", null for rests — the source of truth
  accidental?: 'sharp' | 'flat' | 'natural' | null  // Derived mirror of pitch (see below)
  accidentalDisplay?: 'auto' | 'show' | 'hide' | 'courtesy'  // Display policy; omitted === 'auto'
  tied?: boolean              // Tied to next note
  isRest?: boolean            // Redundant with event for clarity
}
```

> **`pitch` is the single source of truth for alteration.** `accidental` is a *derived
> mirror* of the pitch spelling (reconciled from `pitch` on load via
> `reconcileNoteAccidentalMirror`) and is never authoritative for rendering or export —
> the resolver derives the displayed glyph from `pitch` plus the key/measure context.
> `accidentalDisplay` is a separate **display policy** (force / hide / courtesy) that
> never changes the sounding pitch; it only affects whether and how the glyph is drawn.

### Pitch Format

Pitches use **Scientific Pitch Notation**:
- Letter: `C`, `D`, `E`, `F`, `G`, `A`, `B`
- Accidental: `#` (sharp), `b` (flat)
- Octave: `0-9` (middle C = C4)

Examples: `C4`, `F#5`, `Bb3`, `G#2`

### Why Absolute Pitches?

Storing `F#4` instead of "scale degree 4" means:
- **Transposition is explicit**: No ambiguity about enharmonics
- **Key independence**: Score data doesn't change when key changes
- **Rendering clarity**: MusicService determines if accidental is visible

---

## 5a. Chord Symbols

```typescript
ChordSymbol {
  id: string                    // Unique identifier
  measure: number               // 0-based measure index
  quant: number                 // Local quant position within the measure (0 = start)
  symbol: string                // Canonical letter notation: 'Cmaj7', 'Dm', 'G7'
  kindText?: string             // What a MusicXML file writes after the root: '7M' for 'Cmaj7'
}
```

Chord symbols live in `Score.chordTrack[]`, anchored to a **measure-local position**
(`{ measure, quant }`, with `quant` relative to the start of that measure — *not* a
global offset). Measure-local anchoring keeps chords correctly attached when measures
are inserted, deleted, or reflowed. They are independent of staves and render above the
top staff. (An older v1 layout stored a single global `quant`; `migrateChordTrack`
upgrades those scores on load.)

A position is valid where some staff has a note or rest: on its start, which is where the editor
offers a chord, or inside a held one, so that two chords can share a whole note.

An edit inside a measure moves the chords with the notes (`moveChordsWithEvents`), so that every
note that survives keeps the harmony that sounded over it:

- A chord goes where its note or rest goes. One inside a held note keeps its distance from the
  start of that note.
- When the note under a chord is deleted, or no longer lasts until the chord, the chord goes to the
  event that now stands there, unless that one brings a chord of its own.
- A chord over the empty room at the end of a measure (the last note was deleted) stays on its
  beat until a note is entered there.
- While another staff has notes in the measure, the chords stay on their beats: those notes have
  not moved.

A new time signature moves the bar lines, not the music: each chord keeps its place in the stream of
events and gets the measure and quant that place has now (`moveChordsWithBarlines`).

### Input Formats

The `ChordParser` accepts multiple input formats and normalizes them to letter notation:

| Input Format | Example | Stored As |
|---|---|---|
| Letter names | `Cmaj7`, `Am`, `F#dim` | `Cmaj7`, `Am`, `F#dim` |
| Solfège | `Do`, `Re`, `Sol7` | `C`, `D`, `G7` |
| Roman numerals | `IV`, `ii7`, `V` | Resolved from key context |
| Major seventh | `C7M`, `CM7`, `CΔ`, `Cma7` | `Cmaj7` |
| Diminished, half-diminished | `B°`, `Bº`, `Bø`, `Bm7(b5)` | `Bdim`, `Bdim`, `Bm7b5`, `Bm7b5` |
| Tones in brackets or after a slash | `G7(b9)`, `G7(9)`, `G7/9`, `C6/9` | `G7b9`, `G9`, `G9`, `C69` |
| Sign after the number | `C5+`, `E7(#5)`, `G7(9-)` | `Caug`, `Eaug7`, `G7b9` |
| Suspended | `C4`, `Csus`, `C7(4)` | `Csus4`, `Csus4`, `C7sus4` |

A canonical symbol is a root, one of the qualities in `MUSICXML_CHORD_KINDS`, the tones that change
it in a fixed order (`b5 #5 b9 #9 #11 b13`, `sus2 sus4`, `add9 add11 add13`), and a bass note. A
spelling that names anything else (`C7alt`, `C7no5`) is refused with `CHORD_INVALID_QUALITY`; it is
never read as a simpler chord. The spellings themselves are the table `CHORD_SPELLINGS`.

### The Name in a File

MusicXML describes a chord by its kind and says in `<kind text="…">` how to write it. An import keeps
that text in `kindText` when it is not the symbol's own suffix, so that an export gives the chord the
same name again. RiffScore itself shows `symbol`. `UpdateChordCommand` drops `kindText` with the
symbol it named.

### Display Notations

Stored chords can be rendered in different notation systems via `ChordDisplayConfig.notation`:
- `'letter'` — `Cmaj7` (default)
- `'roman'` — `IVmaj7`
- `'nashville'` — `4maj7`
- `'fixedDo'` — `Domaj7`
- `'movableDo'` — `Famaj7` (relative to key)

Every notation writes the whole suffix (`G7b9` is `V7b9`, `57b9`, `Sol7b9`).

---

## 5b. Repeats and Endings

```typescript
RepeatSign {
  type: 'start' | 'end'         // |: on the left bar line, :| on the right one
  measureIndex: number          // 0-based
  times?: number                // How often the section is played in all ('end' only); omitted === 2
}

Ending {
  numbers: number[]             // The passes that play it: [1], or [1, 2] for one bracket over two
  startMeasureIndex: number     // 0-based
  endMeasureIndex: number       // 0-based, inclusive
}
```

Both live on the score, beside the chord track: a repeat belongs to the music, not to one staff.
They are anchored by measure index, and the commands that add, remove or re-bar measures keep them
on their music. An end repeat without a start goes back to the measure after the previous end
repeat, or to the first measure. Repeats do not nest. See
[ADR 022](./adr/022-repeats-and-endings.md).

`getPlaybackOrder(score)` (`src/services/repeats/PlaybackOrder.ts`) writes a score out as the
measures that are played, one after the other, each with its pass. It leaves no measure out: endings
that would (a "2." with no "1." before it) are played as if they had no brackets.

A bar that a repeat sign or an ending cuts in two is two measures, each with `isPickup: true`: that
flag marks a measure that is *meant* to be shorter than the meter, wherever it stands. It is played
and exported at the length of its music. An under-full measure without the flag is unfinished, and
its remainder counts as rests.

---

## 6. Quant System

**Quants** are the smallest rhythmic unit in RiffScore:

```
1 whole note    = 64 quants
1 quarter note  = 16 quants
1 eighth note   =  8 quants
1 sixteenth     =  4 quants
1 sixtyfourth   =  1 quant   ← smallest unit
```

### Why 64?

64 divides evenly by:
- 1, 2, 4, 8, 16, 32, 64

This supports:
- Standard durations down to 64th notes (1 quant)
- Binary subdivisions align cleanly with power-of-2 durations
- Dotted values (quarter dot = 24 quants)

### Quant → Duration

```typescript
function quantToDuration(quants: number): { duration: string, dotted: boolean } {
  if (quants === 96) return { duration: 'whole', dotted: true };
  if (quants === 64) return { duration: 'whole', dotted: false };
  if (quants === 48) return { duration: 'half', dotted: true };
  // ... etc
}
```

---

## 7. Tuplets

Tuplets are described by an **inline object** on `ScoreEvent.tuplet` (there is no
standalone `TupletInfo` type):

```typescript
tuplet?: {
  ratio: [number, number]     // e.g., [3, 2] — 3 notes in the space of 2
  groupSize: number           // Total notes in the tuplet group (e.g., 3 for a triplet)
  position: number            // Position within the group (0-based)
  baseDuration?: string       // Base duration of the tuplet (e.g., 'eighth')
  id?: string                 // Unique ID shared by the group
}
```

### Triplet Example

Three eighth notes in the space of two:
- Each note: 8 × (2/3) ≈ 5.33 quants (rounded)
- Total: 16 quants (same as two eighths)

```typescript
// Triplet eighths
{ duration: 'eighth', tuplet: { ratio: [3, 2], groupSize: 3, position: 0 } }
{ duration: 'eighth', tuplet: { ratio: [3, 2], groupSize: 3, position: 1 } }
{ duration: 'eighth', tuplet: { ratio: [3, 2], groupSize: 3, position: 2 } }
```

---

## 8. Rest Modeling

Rests are `ScoreEvent` objects with `isRest: true`:

```typescript
{
  id: 'rest1',
  duration: 'quarter',
  dotted: false,
  isRest: true,
  notes: [{ id: 'r1', pitch: null, isRest: true }]
}
```

### Why notes[] for Rests?

- **Selection consistency**: Same structure for selecting notes and rests
- **Multi-voice support**: Future support for rests in specific voices
- **Simpler type handling**: No union types needed

---

## 9. Selection Model

```typescript
Selection {
  staffIndex: number
  measureIndex: number | null
  eventId: string | null
  noteId: string | null
  selectedNotes: SelectedNote[]
  anchor?: SelectedNote | null
  verticalAnchors?: VerticalAnchors | null
  chordId?: string | null       // Selected chord symbol ID
  chordTrackFocused?: boolean    // True when chord track has focus
}

SelectedNote {
  staffIndex: number
  measureIndex: number
  eventId: string
  noteId: string | null         // null for single-note events
}
```

See [SELECTION.md](./SELECTION.md) for full selection model documentation.

---

## 10. Key Files

| File | Purpose |
|------|---------|
| `src/types.ts` | All type definitions |
| `src/utils/core.ts` | Duration math (`getNoteDuration`) |
| `src/services/MusicService.ts` | Pitch operations |

---

[← Back to README](../README.md)
