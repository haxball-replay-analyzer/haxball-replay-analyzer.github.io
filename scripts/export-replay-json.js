// Powtórka .hbr2 → JSON (B-07): cienka nakładka na exportReplayJson z @hbra/replay-core.
//
//   node scripts/export-replay-json.js <plik.hbr2> [opcje]
//
// Opcje:
//   --out=<plik.json>     zapis do pliku (domyślnie standardowe wyjście)
//   --pretty              JSON z wcięciami
//   --every=<ticki>       co ile ticków klatka pozycji (domyślnie 60 = 1 s; 0 = bez klatek)
//   --from=<czas>         początek okna zdarzeń i klatek: tick (12345) albo czas powtórki (m:ss, h:mm:ss, m:ss.s)
//   --to=<czas>           koniec okna (jak --from)
//   --around=<czas>       okno ± --span wokół chwili (np. zgłoszenie protestu); zastępuje --from/--to
//   --span=<s>            połowa okna dla --around w sekundach (domyślnie 5)
//   --chat                czat graczy w zdarzeniach (domyślnie bez: nicki i rozmowy tylko, gdy potrzebne)
//   --no-announcements    bez ogłoszeń pokoju (komunikaty bota)
//   --precision=<n>       miejsca po przecinku pozycji (domyślnie 1)
//   --no-race             bez wykrywania wyścigu i części race
//   --football / --no-football   mecze piłkarskie zawsze / nigdy (domyślnie: gdy to nie wyścig)
//   --known-tracks=<plik.json>   tablica znanych torów dla createRaceStats ({ id, name, geometryHash, … })
//
// Kod wyjścia: 0 = dobrze, 1 = błąd powtórki (komunikat i kod na stderr), 2 = złe argumenty.
// Trzymaj powtórki i wyniki poza repo (nicki, czat).
'use strict';
const fs = require('fs');

const USAGE = 'użycie: node scripts/export-replay-json.js <plik.hbr2> [--out=plik.json] [--pretty] [--every=60] '
  + '[--from=czas] [--to=czas] [--around=czas --span=5] [--chat] [--no-announcements] [--precision=1] '
  + '[--no-race] [--football|--no-football] [--known-tracks=plik.json]';

const TICKS_PER_SEC = 60;

// "12345" → tick 12345; "m:ss", "h:mm:ss" (sekundy mogą mieć ułamek) → tick = sekundy × 60
function parseTick(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const m = /^(?:(\d+):)?(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(value);
  if (!m) return null;
  const sec = (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
  return Math.round(sec * TICKS_PER_SEC);
}

function parseArgs(argv) {
  const opts = {};
  const files = [];
  let out = null;
  let pretty = false;
  let around = null;
  let span = 5;
  let knownTracks = null;
  for (const a of argv) {
    if (!a.startsWith('--')) { files.push(a); continue; }
    const eq = a.indexOf('=');
    const key = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const val = eq < 0 ? null : a.slice(eq + 1);
    const need = () => { if (val === null || val === '') throw new Error(`--${key} wymaga wartości`); return val; };
    const num = () => { const n = Number(need()); if (!Number.isFinite(n) || n < 0) throw new Error(`--${key}: liczba >= 0`); return n; };
    const tick = () => { const t = parseTick(need()); if (t === null) throw new Error(`--${key}: tick albo m:ss`); return t; };
    switch (key) {
      case 'out': out = need(); break;
      case 'pretty': pretty = true; break;
      case 'every': opts.every = Math.floor(num()); break;
      case 'from': opts.from = tick(); break;
      case 'to': opts.to = tick(); break;
      case 'around': around = tick(); break;
      case 'span': span = num(); break;
      case 'chat': opts.chat = true; break;
      case 'no-announcements': opts.announcements = false; break;
      case 'precision': opts.precision = Math.min(6, Math.floor(num())); break;
      case 'no-race': opts.race = false; break;
      case 'football': opts.football = true; break;
      case 'no-football': opts.football = false; break;
      case 'known-tracks': knownTracks = need(); break;
      default: throw new Error(`nieznana opcja --${key}`);
    }
  }
  if (files.length !== 1) throw new Error('podaj jeden plik .hbr2');
  if (around !== null) {
    const half = Math.round(span * TICKS_PER_SEC);
    opts.from = Math.max(0, around - half);
    opts.to = around + half;
  }
  if (opts.from != null && opts.to != null && opts.to < opts.from) throw new Error('--to przed --from');
  return { file: files[0], out, pretty, knownTracks, opts };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  if (args.knownTracks) args.opts.knownTracks = JSON.parse(fs.readFileSync(args.knownTracks, 'utf8'));
  const { exportReplayJson } = await import('@hbra/replay-core');
  let doc;
  try {
    doc = exportReplayJson(fs.readFileSync(args.file), args.opts);
  } catch (e) {
    console.error(`błąd powtórki${e.code ? ' (' + e.code + ')' : ''}: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  const text = JSON.stringify(doc, null, args.pretty ? 1 : 0);
  if (args.out) {
    fs.writeFileSync(args.out, text);
    console.error(`zapisano ${args.out} (${text.length} B): ${doc.mode}, ${doc.players.length} graczy, `
      + `${doc.events.length} zdarzeń, ${doc.frames ? doc.frames.samples.length : 0} klatek`);
  } else {
    process.stdout.write(text + '\n');
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}

module.exports = { parseArgs, parseTick };
