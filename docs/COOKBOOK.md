[← Back to README](../README.md)

# RiffScore Cookbook

> Task-oriented recipes for common use cases.

> **See also**: [API Reference](./API.md) • [Configuration](./CONFIGURATION.md) • [Coding Patterns](./CODING_PATTERNS.md)

---

## 1. Entry Recipes

### Write a C Major Scale

In 4/4 time, one measure holds 4 quarter notes. Use `.select()` to advance to the next measure when needed.

```javascript
const score = window.riffScore.active;

// Measure 1: C4-F4
score.select(0)
   .addNote('C4', 'quarter')
   .addNote('D4', 'quarter')
   .addNote('E4', 'quarter')
   .addNote('F4', 'quarter');

// Measure 2: G4-C5
score.select(1)
   .addNote('G4', 'quarter')
   .addNote('A4', 'quarter')
   .addNote('B4', 'quarter')
   .addNote('C5', 'quarter');
```

### Write a Scale Using Eighth Notes (Single Measure)

```javascript
const score = window.riffScore.active;

// All 8 notes fit in one 4/4 measure as eighths
score.select(0)
   .addNote('C4', 'eighth')
   .addNote('D4', 'eighth')
   .addNote('E4', 'eighth')
   .addNote('F4', 'eighth')
   .addNote('G4', 'eighth')
   .addNote('A4', 'eighth')
   .addNote('B4', 'eighth')
   .addNote('C5', 'eighth');
```

### Build a Chord Progression (I-IV-V-I)

```javascript
const score = window.riffScore.active;

// Measure 1: C major chord (half note)
score.select(0)
   .addNote('C4', 'half')
   .move('left')
   .addTone('E4')
   .addTone('G4')
   .move('right');

// Same measure: F major (cursor auto-advances after addNote)
score.addNote('F4', 'half')
   .move('left')
   .addTone('A4')
   .addTone('C5')
   .move('right');

// Measure 2: G major then C major
score.select(1)
   .addNote('G4', 'half')
   .move('left')
   .addTone('B4')
   .addTone('D5')
   .move('right');

score.addNote('C4', 'half')
   .move('left')
   .addTone('E4')
   .addTone('G4')
   .move('right');
```

### Enter Rests

```javascript
const score = window.riffScore.active;

score.select(0)
   .addNote('C4', 'quarter')
   .addRest('quarter')
   .addNote('E4', 'quarter')
   .addRest('quarter');
```

---

## 1a. Chord Symbol Recipes

### Add a Chord Progression

```javascript
const score = window.riffScore.active;

// Chords anchor to existing events: a chord can only sit over a note or rest (on its
// start, or inside a held one), and a fresh score's measures are empty. So add a note at
// beat 1 of each measure first, then attach the chord there. Positions are measure-local
// — { measure, quant } where quant is relative to the start of the measure
// (0 = beat 1), NOT a global offset.
score.select(0).addNote('C4', 'whole')   // event at beat 1 of measure 1
     .select(1).addNote('A3', 'whole')   //                    measure 2
     .select(2).addNote('G3', 'whole')   //                    measure 3
     .select(3).addNote('C4', 'whole');  //                    measure 4

// I-IV-V-I in C major (one chord per measure)
score.addChord({ measure: 0, quant: 0 }, 'C')
     .addChord({ measure: 1, quant: 0 }, 'F')
     .addChord({ measure: 2, quant: 0 }, 'G7')
     .addChord({ measure: 3, quant: 0 }, 'C');

// Tip: call getValidChordPositions() to list where the notes and rests start.
```

### Navigate and Edit Chords

```javascript
const score = window.riffScore.active;

// Select and change the second chord
score.selectFirstChord()
     .selectNextChord()       // Now on the second chord
     .updateChord(score.getSelectedChord().id, 'Dm7');
```

### Change Chord Display

> [!NOTE]
> `setChordDisplay()` and `setChordPlayback()` are **not yet implemented** — they return a `NOT_IMPLEMENTED` error. The getter methods (`getChordDisplay()`, `getChordPlayback()`) work and return the current config. See [#207](https://github.com/joekotvas/RiffScore/issues/207).

```javascript
const score = window.riffScore.active;

// Display chords as Roman numerals
score.setChordDisplay({ notation: 'roman' });

// Display as Nashville numbers with typographic symbols
score.setChordDisplay({ notation: 'nashville', useSymbols: true });
```

---

## 2. Editing Recipes

### Transpose Selection Up an Octave

```javascript
const score = window.riffScore.active;

score.selectAll('measure')
   .transposeDiatonic(7);  // +7 steps = up one octave (diatonic)
```

### Change Duration of Selected Notes

```javascript
const score = window.riffScore.active;

// First add a note, then modify its duration
score.select(0).addNote('C4', 'quarter');

// Move back to the note and change duration
score.move('left').setDuration('eighth', true);  // true = dotted
```

### Convert Notes to Rests

```javascript
const score = window.riffScore.active;

score.selectAll('measure')
   .setInputMode('rest');  // Switch to rest entry mode
```

### Choose the Length and Accidental of the Next Clicked Note

```javascript
const score = window.riffScore.active;

// From your own toolbar: the ghost note and the next click take it, selected notes do not
score.setEntry({ duration: 'half', dotted: true });
score.setEntry({ dotted: false });  // still a half note
score.setEntry({ accidental: 'sharp' });  // null: back to the key signature
```

### Repeat a Section with Endings

Four measures, the first two played three times: the last of them has one ending for the first two
passes and another for the third.

```javascript
const score = window.riffScore.active;

// |: 1 |1., 2. 2 :| 3 times |3. 3 | 4 |
score.setRepeatSign('start', 0)
   .setRepeatSign('end', 1, 3)
   .setEnding([1, 2], 1)
   .setEnding([3], 2);

// Without measures, the selected ones are meant
score.select(3).setRepeatSign('end');
```

---

## 3. Observability & Batch Operations

### Monitor System Health

Listen to the `batch` event to track high-level modifying actions for analytics or debugging, decoupling logic from low-level state changes.

```javascript
const score = window.riffScore.active;

score.on('batch', (payload) => {
  console.log(`[${payload.timestamp}] Action: ${payload.label}`);
});
```

### Batch with Transaction (Single Undo Step)

```javascript
const score = window.riffScore.active;

score.select(0);
score.beginTransaction();

for (let i = 0; i < 16; i++) {
  score.addNote(`C${(i % 3) + 4}`, 'sixteenth');
}

score.commitTransaction('Add Scale Run');  // All 16 notes = 1 undo step
```

> **Note**: Without transactions, each `addNote` is a separate undo step. Transactions ensure atomicity for complex scripts.

### Fill Measure with Rest

```javascript
const score = window.riffScore.active;

score.select(2)  // Measure 3
   .addRest('whole');
```

---

## 4. Validation & Errors

### Safe Input Handling

The API validates inputs and returns a result object. You can check the operation status immediately or inspect persistent error flags.

```javascript
const score = window.riffScore.active;

// This will log an error and set hasError=true
score.addNote('InvalidPitch');

if (!score.ok) {
  console.error('Operation failed:', score.result.message);
  console.error('Error code:', score.result.code);
}

// Sticky error state allows checking after a chain
score.select(0).addNote('C4').move('left').addNote('InvalidPitch').move('right').addNote('E4');

if (score.hasError) {
  console.warn('One or more operations in the chain failed');
  score.clearStatus(); // Reset the error flag
}
```

### Batch Result Collection

Use `collect()` to capture results from multiple operations for validation or reporting.

```javascript
const score = window.riffScore.active;

const report = score.collect((api) => {
  api.select(0)
     .addNote('C4', 'quarter')
     .addNote('InvalidPitch') // Will result in error
     .addNote('E4', 'quarter');
});

console.log(`Batch processed with ${report.errors.length} errors.`);
if (!report.ok) {
  report.errors.forEach(err => console.error(err.message));
}
```

---

## 5. Integration Recipes

> [!NOTE]
> **Callback Timing:** Event callbacks fire after React processes state updates (via `useEffect`), not synchronously.
> This ensures callbacks receive guaranteed-fresh data. See [API.md > Events](./API.md#16-events--subscriptions) for details.

### Auto-Save to Backend

```javascript
const score = window.riffScore.active;

const unsub = score.on('score', (newScore) => {
  fetch('/api/scores', {
    method: 'POST',
    body: JSON.stringify(newScore)
  });
});
```

### Sync Selection with External UI

```javascript
const score = window.riffScore.active;

score.on('selection', (selection) => {
  if (selection.eventId) {
    highlightInExternalPiano(selection.noteId);
  }
});
```

### React to Batch Operations (Transactions)

```javascript
const score = window.riffScore.active;

score.on('batch', (payload) => {
  console.log(`Batch "${payload.label}" committed at ${payload.timestamp}`);
  console.log('Commands:', payload.commands.map(c => c.type).join(', '));
  // Use this to sync external state more efficiently than listening to every 'score' event
});
```

### Control Playback

```javascript
const score = window.riffScore.active;

// Playback API is integrated with Tone.js (lazy-loaded)
score.play();     // Start playback
score.pause();    // Pause (retains position)
score.stop();     // Stop and reset to beginning
score.rewind(2);  // Jump to measure 2
```

> **Note**: First playback may have a brief delay (~1-2s) while Tone.js loads. Subsequent playback is instant.
>
> **Content-Security-Policy**: Playback works whether or not the policy allows workers from `blob:` URLs. With `worker-src blob:` its clock runs in a worker, which browsers do not slow down in a background tab. Without it the clock runs on timeouts, and the browser console names the blocked worker.

---

## 6. Export Recipes

### Save as JSON

```javascript
const score = window.riffScore.active;

const json = score.export('json');
localStorage.setItem('savedScore', json);
```

### Save as MusicXML

```javascript
const score = window.riffScore.active;

const xml = score.export('musicxml');
downloadFile('score.musicxml', xml, 'application/xml');
```

### Load Saved Score

```javascript
const score = window.riffScore.active;

const saved = localStorage.getItem('savedScore');
if (saved) {
  score.loadScore(JSON.parse(saved));
}
```

> **Note**: `loadScore` replaces the entire current composition.

---

## 7. Query Recipes

### Get Current Score State

```javascript
const score = window.riffScore.active;

const data = score.getScore();
console.log('Title:', data.title);
console.log('Measures:', data.staves[0].measures.length);
```

### Get Current Selection

```javascript
const score = window.riffScore.active;

const sel = score.getSelection();
console.log('Staff:', sel.staffIndex);
console.log('Event ID:', sel.eventId);
console.log('Selected notes:', sel.selectedNotes.length);
```

### Select Event at Quant Position

Use `selectAtQuant()` to target an event by its rhythmic position within a measure.

```javascript
const score = window.riffScore.active;

// Select the event at beat 2 of measure 1 (quant 16 = one quarter note in)
score.selectAtQuant(0, 16);

// Select at beat 3 of measure 3 on the bass staff
score.selectAtQuant(2, 32, 1);

// Quant reference (4/4 time, 64 quants per measure):
// Beat 1: quant 0
// Beat 2: quant 16
// Beat 3: quant 32
// Beat 4: quant 48
```

> **Note**: If no event exists at the exact quant, the cursor moves to that position as a ghost cursor (ready to insert).

### Get Configuration

```javascript
const score = window.riffScore.active;

const config = score.getConfig();
console.log('BPM:', config.score?.bpm);
```

---

## 8. Multiple Instances

### Target Specific Editor

```javascript
// If you have <RiffScore id="left-hand" /> and <RiffScore id="right-hand" />
const leftScore = window.riffScore.get('left-hand');
const rightScore = window.riffScore.get('right-hand');

leftScore?.addNote('C3', 'quarter');
rightScore?.addNote('G4', 'quarter');
```

### Get Currently Active Editor

```javascript
const score = window.riffScore.active;  // Most recently focused/mounted

if (score) {
  score.addNote('C4', 'quarter');
}
```

---

[← Back to README](../README.md)
