// Różnice silnika HaxBalla (B-37): nasz packages/replay-core/src/haxball.js a nowszy klient game-min-*.js.
//
//   node scripts/engine-diff.js <game-min-*.js> [--ours=<haxball.js>] [--json] [--verbose]
//
// Nazwy po minifikacji są w każdym buildzie inne, a nowe buildy mają klasy ES6 zamiast prototype, więc
// zwykły diff nic nie daje. Skrypt porównuje drzewa składni (parser espree, ten sam co w ESLint):
//
// 1. Klasy zdarzeń (format .hbr2): lista rejestracji (najdłuższy ciąg wywołań X.y(Klasa) z jedną klasą,
//    u nas kc.fj: m.Ha(rb), m.Ha(na), …), czyli identyfikatory zdarzeń = kolejność. Dla każdej klasy pola
//    serializacji: metoda odczytu (this.pole = czytnik.metoda()) i zapisu (pisarz.metoda(this.pole)),
//    typ każdego pola z metod klasy czytnika/pisarza nazwanych po wywołaniach DataView (getUint8,
//    setFloat64…), pola numerowane w kolejności użycia. Kod HBRA dla starszych wersji .hbr2 (parametr
//    version) liczony jak dla wersji 3.
// 2. Stałe fizyki: funkcje klas fizyki z haxball.js (PHYSICS niżej) dopasowane do funkcji nowego pliku po
//    odcisku drzewa składni (zmienne lokalne bez nazw, pola numerowane w kolejności użycia, liczby pominięte;
//    var/let, przecinki, bloki { }, a /= b i parametry bez znaczenia). Para z innymi liczbami = zmiana stałej;
//    brak pary = zmieniona funkcja (najbliższa podobna, z różnicą liczb, jeśli jest).
//    Dopiski HBRA (słuchacz statystyk, gałęzie dla wersji 1–2, lista słuchaczy pokoju, limit rozpakowania)
//    są pomijane; przyspieszenie zderzeń HBRA (366d425) w świecie dysków Fa.C zostaje jako różnica.
//
// Wynik: tekst (albo --json). Skrypt nie wypisuje kodu, tylko nazwy i liczby. Kod wyjścia: 0 = bez różnic
// w zdarzeniach i stałych fizyki, 1 = są różnice, 2 = złe argumenty albo plik bez rozpoznanej rejestracji.
// Pliki game-min-*.js (kod HaxBalla bez licencji) trzymaj poza publicznym repo.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_OURS = path.join(__dirname, '..', 'packages', 'replay-core', 'src', 'haxball.js');

// Klasy fizyki w naszym haxball.js (nazwy stałe w repo): wektor, wierzchołek, odcinek, płaszczyzna, więz,
// dysk, właściwości dysku gracza, świat dysków, mecz (krok gry, gole, czas), stadion (wartości domyślne
// i wbudowane stadiony).
const PHYSICS = {
  H: 'wektor',
  B: 'wierzchołek',
  E: 'odcinek',
  L: 'płaszczyzna',
  nb: 'więz (joint)',
  ca: 'dysk',
  ua: 'fizyka gracza',
  Fa: 'świat dysków',
  O: 'mecz',
  h: 'stadion'
};

// Identyfikatory dopisków HBRA: instrukcje z nimi nie wchodzą do odcisku.
const HBRA_MARKERS = new Set([
  'statsListener', 'footballStats', 'roomListeners', 'roomDispatch', 'inflateRawLimited', 'inflateBudget',
  'setInflateBudget', 'replayVersion', 'QmByVersion', 'ready', 'ball', 'ballDisc', 'legacy'
]);

const DATAVIEW_GET = /^get(Uint8|Int8|Uint16|Int16|Uint32|Int32|Float32|Float64|BigInt64|BigUint64)$/;
const DATAVIEW_SET = /^set(Uint8|Int8|Uint16|Int16|Uint32|Int32|Float32|Float64|BigInt64|BigUint64)$/;

// Nazwy, które minifikator zostawia: w odcisku zostają jak są. Identyfikatory: obiekty globalne (Math, DataView…).
// Pola i metody: wbudowanych obiektów i prototypów, bez nazw jednoliterowych (Math.E), bo takie nazwy
// minifikator daje też polom HaxBalla.
const KEEP_IDS = new Set(Object.getOwnPropertyNames(globalThis).filter((k) => k.length > 2));
const KEEP = (() => {
  const s = new Set();
  const add = (o) => { for (const k of Object.getOwnPropertyNames(o)) if (k.length > 1) s.add(k); };
  for (const o of [Math, JSON, Object, Number, String, Array, Promise, Reflect,
    Object.prototype, Array.prototype, String.prototype, Number.prototype, Function.prototype,
    DataView.prototype, ArrayBuffer.prototype, Uint8Array.prototype, Map.prototype, Set.prototype,
    Error.prototype, Date.prototype, RegExp.prototype, Promise.prototype]) add(o);
  for (const k of ['buffer', 'byteLength', 'byteOffset', 'length', 'prototype', 'constructor', 'name', 'message',
    'stack', 'apply', 'call', 'bind']) s.add(k);
  return s;
})();

function loadParser() {
  let parse;
  try {
    const espree = require('espree');
    parse = (code, sourceType) => espree.parse(code, { ecmaVersion: 'latest', sourceType });
  } catch {
    const acorn = require('acorn');
    parse = (code, sourceType) => acorn.parse(code, { ecmaVersion: 'latest', sourceType });
  }
  return (code) => {
    try {
      return parse(code, 'module');
    } catch {
      return parse(code, 'script');
    }
  };
}

const SKIP_KEYS = new Set(['type', 'start', 'end', 'loc', 'range', 'parent', 'raw', 'comments', 'tokens']);

function children(node) {
  const out = [];
  for (const k in node) {
    if (SKIP_KEYS.has(k)) continue;
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') out.push(c); }
    else if (v && typeof v.type === 'string') out.push(v);
  }
  return out;
}

function walk(node, visit, parent) {
  if (visit(node, parent) === false) return;
  for (const c of children(node)) walk(c, visit, node);
}

function isFunction(n) {
  return n && (n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration' || n.type === 'ArrowFunctionExpression');
}

function memberName(n) {
  if (!n || n.type !== 'MemberExpression' || n.computed) return null;
  return n.property.type === 'Identifier' ? n.property.name : null;
}

function mentions(node, names) {
  let hit = false;
  walk(node, (n) => {
    if (hit) return false;
    if (n.type === 'Identifier' && names.has(n.name)) hit = true;
    return !hit;
  });
  return hit;
}

// Stała wartość testu przy version = 3 (kod HBRA dla wersji 1 i 2): true / false / undefined (nieznana).
function evalVersion(n) {
  switch (n.type) {
    case 'Identifier': return n.name === 'version' ? 3 : undefined;
    case 'Literal': return n.value;
    case 'UnaryExpression': {
      const v = evalVersion(n.argument);
      if (v === undefined) return undefined;
      return n.operator === '!' ? !v : n.operator === '-' ? -v : undefined;
    }
    case 'LogicalExpression': {
      const l = evalVersion(n.left);
      const r = evalVersion(n.right);
      if (n.operator === '&&') return l === false || r === false ? false : l === undefined || r === undefined ? undefined : Boolean(l && r);
      if (n.operator === '||') return l === true || r === true ? true : l === undefined || r === undefined ? undefined : Boolean(l || r);
      return undefined;
    }
    case 'BinaryExpression': {
      const l = evalVersion(n.left);
      const r = evalVersion(n.right);
      if (l === undefined || r === undefined) return undefined;
      switch (n.operator) {
        case '==': return l == r; // porównanie jak w kodzie klienta (null == version)
        case '!=': return l != r;
        case '===': return l === r;
        case '!==': return l !== r;
        case '<': return l < r;
        case '<=': return l <= r;
        case '>': return l > r;
        case '>=': return l >= r;
        default: return undefined;
      }
    }
    default: return undefined;
  }
}

const VERSION = new Set(['version']);

// Węzeł po uproszczeniu kodu HBRA: gałąź warunku z version wybrana dla wersji 3, instrukcje z dopiskami
// HBRA usunięte (null = pominąć).
function simplify(n) {
  if ((n.type === 'ConditionalExpression' || n.type === 'IfStatement') && mentions(n.test, VERSION)) {
    const v = evalVersion(n.test);
    if (v === true) return n.consequent;
    if (v === false) return n.alternate || null;
  }
  if (n.type === 'LogicalExpression' && mentions(n.left, VERSION)) {
    const v = evalVersion(n.left);
    if (n.operator === '&&' && v === false) return null;
    if (n.operator === '||' && v === true) return null;
  }
  // dopiski HBRA: instrukcja, deklaracja, element listy z przecinkiem albo if z takim warunkiem
  if (n.type === 'ExpressionStatement' && mentions(n.expression, HBRA_MARKERS)) return null;
  // if (warunek HBRA, np. legacy = wersja 1–2) A else B: zostaje B (kod klienta), bez else: całość pominięta
  if ((n.type === 'IfStatement' || n.type === 'ConditionalExpression') && mentions(n.test, HBRA_MARKERS)) return n.alternate || null;
  if (n.type === 'VariableDeclaration' && n.declarations.some((d) => mentions(d, HBRA_MARKERS))) {
    const declarations = n.declarations.filter((d) => !mentions(d, HBRA_MARKERS));
    return declarations.length ? { ...n, declarations } : null;
  }
  if (n.type === 'SequenceExpression' && n.expressions.some((e) => mentions(e, HBRA_MARKERS))) {
    const expressions = n.expressions.filter((e) => !mentions(e, HBRA_MARKERS));
    return expressions.length > 1 ? { ...n, expressions } : expressions[0] || null;
  }
  return n;
}

// Odcisk funkcji: lista znaczników. numbers: true = liczby z wartością, false = sama litera N.
function fingerprint(fn, numbers) {
  const props = new Map();
  const out = [];
  // zmienne lokalne bez numerów: minifikatory różnie używają zmiennych ponownie (var a dla dwóch wartości)
  const idTok = (name) => (KEEP_IDS.has(name) ? 'I:' + name : 'I');
  const propTok = (name) => {
    if (KEEP.has(name)) return 'P:' + name;
    if (!props.has(name)) props.set(name, props.size);
    return 'P#' + props.get(name);
  };
  const emit = (node) => {
    let n = simplify(node);
    while (n && n !== node) { node = n; n = simplify(node); }
    if (!n) return;
    // Różnice minifikatorów bez znaczenia: var a = 1, b = 2 / let a = 1 / a = 1 to to samo przypisanie
    // (deklaracja bez wartości znika); a, b (przecinek) jak osobne instrukcje; bez znaczników bloku { }
    // i instrukcji wyrażenia (if (x) a, b; = if (x) { a; b }).
    if (n.type === 'VariableDeclaration') {
      for (const d of n.declarations) if (d.init) { out.push('AssignmentExpression='); emit(d.id); emit(d.init); }
      return;
    }
    if (n.type === 'SequenceExpression') {
      for (const e of n.expressions) emit(e);
      return;
    }
    if (n.type === 'BlockStatement' || n.type === 'ExpressionStatement') {
      for (const c of children(n)) emit(c);
      return;
    }
    switch (n.type) {
      case 'Identifier': if (n.name !== 'version') out.push(idTok(n.name)); return; // version: argument HBRA
      case 'Literal':
        if (typeof n.value === 'number') out.push(numbers ? 'N:' + n.value : 'N');
        else if (typeof n.value === 'string') out.push('S:' + n.value);
        else out.push('L:' + String(n.value));
        return;
      case 'AssignmentExpression':
        // a /= b = a = a / b
        if (n.operator !== '=' && !/^(&&|\|\||\?\?)=$/.test(n.operator)) {
          out.push('AssignmentExpression=');
          emit(n.left);
          out.push('BinaryExpression' + n.operator.slice(0, -1));
          emit(n.left);
          emit(n.right);
          return;
        }
        out.push('AssignmentExpression=');
        emit(n.left);
        emit(n.right);
        return;
      case 'ForStatement':
        // for (var i = 0, c = x; …) = przypisania przed pętlą
        if (n.init) emit(n.init);
        out.push('ForStatement');
        for (const c of [n.test, n.update, n.body]) if (c) emit(c);
        return;
      case 'MemberExpression':
        out.push('.');
        emit(n.object);
        if (n.computed) { out.push('['); emit(n.property); } else out.push(propTok(n.property.name));
        return;
      case 'Property':
      case 'MethodDefinition':
        out.push(n.type);
        if (n.computed || n.key.type !== 'Identifier') emit(n.key); else out.push(propTok(n.key.name));
        emit(n.value);
        return;
      default:
        out.push(n.type + (n.operator ? n.operator : ''));
        for (const c of children(n)) emit(c);
    }
  };
  // bez parametrów: stary minifikator używa nadmiarowych parametrów jak zmiennych lokalnych
  emit(fn.body);
  return out;
}

const hash = (tokens) => crypto.createHash('sha1').update(tokens.join(' ')).digest('hex').slice(0, 12);

// Klasy w pliku: konstruktor, metody, statyczne. Oba style: function X() + X.prototype = C(S.prototype, {…})
// albo class X extends S { … }.
function collectClasses(ast) {
  const classes = new Map();
  const get = (name) => {
    if (!classes.has(name)) classes.set(name, { name, ctor: null, methods: new Map(), statics: new Map(), superName: null });
    return classes.get(name);
  };
  const fromObject = (cls, obj) => {
    for (const p of obj.properties) {
      if (p.type !== 'Property' || p.computed || !isFunction(p.value)) continue;
      const key = p.key.type === 'Identifier' ? p.key.name : String(p.key.value);
      cls.methods.set(key, p.value);
    }
  };
  const fromClass = (name, node) => {
    const cls = get(name);
    if (node.superClass && node.superClass.type === 'Identifier') cls.superName = node.superClass.name;
    for (const md of node.body.body) {
      if (md.type !== 'MethodDefinition' || md.computed) continue;
      const key = md.key.type === 'Identifier' ? md.key.name : String(md.key.value);
      if (md.kind === 'constructor') cls.ctor = md.value;
      else if (md.static) cls.statics.set(key, md.value);
      else cls.methods.set(key, md.value);
    }
  };
  walk(ast, (n) => {
    if (n.type === 'FunctionDeclaration' && n.id) {
      const cls = get(n.id.name);
      if (!cls.ctor) cls.ctor = n;
    } else if (n.type === 'ClassDeclaration' && n.id) {
      fromClass(n.id.name, n);
    } else if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && n.init.type === 'ClassExpression') {
      fromClass(n.id.name, n.init);
    } else if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && !n.left.computed && n.left.object.type === 'Identifier') {
      const owner = n.left.object.name;
      const prop = memberName(n.left);
      if (prop === 'prototype') {
        const cls = get(owner);
        const r = n.right;
        if (r.type === 'ObjectExpression') fromObject(cls, r);
        else if (r.type === 'CallExpression') {
          const objArg = r.arguments.find((a) => a.type === 'ObjectExpression');
          if (objArg) fromObject(cls, objArg);
          const first = r.arguments[0];
          if (first && first.type === 'MemberExpression' && first.object.type === 'Identifier' && memberName(first) === 'prototype') cls.superName = first.object.name;
        }
      } else if (isFunction(n.right)) {
        get(owner).statics.set(prop, n.right);
      } else if (n.right.type === 'ClassExpression') {
        fromClass(owner + '.' + prop, n.right);
      }
    }
  });
  return classes;
}

// Najdłuższy ciąg rejestracji X.y(Klasa) (instrukcje albo wyrażenie z przecinkami): lista klas zdarzeń.
function findRegistration(ast, classes) {
  let best = { callee: null, list: [] };
  const consider = (exprs) => {
    let callee = null;
    let run = [];
    const flush = () => {
      if (run.length > best.list.length) best = { callee, list: run };
      run = [];
      callee = null;
    };
    for (const e of exprs) {
      const ok = e && e.type === 'CallExpression' && e.callee.type === 'MemberExpression' && !e.callee.computed &&
        e.callee.object.type === 'Identifier' && e.arguments.length === 1 && e.arguments[0].type === 'Identifier' &&
        classes.has(e.arguments[0].name);
      const name = ok ? e.callee.object.name + '.' + e.callee.property.name : null;
      if (!ok || (callee !== null && name !== callee)) flush();
      if (ok) { callee = name; run.push(e.arguments[0].name); }
    }
    flush();
  };
  walk(ast, (n) => {
    if (n.type === 'BlockStatement' || n.type === 'Program' || n.type === 'StaticBlock') {
      const exprs = [];
      for (const s of n.body) {
        if (s.type === 'ExpressionStatement') {
          if (s.expression.type === 'SequenceExpression') exprs.push(...s.expression.expressions);
          else exprs.push(s.expression);
        } else exprs.push(null);
      }
      consider(exprs);
    } else if (n.type === 'SequenceExpression') {
      consider(n.expressions);
    }
  });
  return best;
}

// Klasa czytnika / pisarza: najwięcej metod z wywołaniami DataView get* / set*.
function findIoClass(classes, re) {
  let best = null;
  let bestCount = 0;
  for (const cls of classes.values()) {
    let count = 0;
    for (const fn of cls.methods.values()) {
      let hit = false;
      walk(fn, (n) => { if (!hit && n.type === 'CallExpression' && re.test(memberName(n.callee) || '')) hit = true; return !hit; });
      if (hit) count++;
    }
    if (count > bestCount) { best = cls; bestCount = count; }
  }
  return best;
}

// Etykiety metod czytnika/pisarza: wywołania DataView i etykiety metod tej samej klasy (this.x()), w kolejności.
// Metody pomocnicze bez DataView (np. powiększenie bufora) nie wchodzą do etykiety.
function ioLabels(cls, re) {
  const labels = new Map();
  const visiting = new Set();
  const label = (name) => {
    if (labels.has(name)) return labels.get(name);
    const fn = cls.methods.get(name);
    if (!fn || visiting.has(name)) return '';
    visiting.add(name);
    const parts = [];
    const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
    const visit = (n, loop) => {
      if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression') {
        const m = memberName(n.callee);
        const mark = loop ? '*' : '';
        if (m && re.test(m)) parts.push(mark + m.replace(/^[gs]et/, '').toLowerCase());
        else if (n.callee.object.type === 'ThisExpression' && m && cls.methods.has(m) && m !== name) {
          const sub = label(m);
          if (sub) parts.push(mark + (sub.includes('+') ? '(' + sub + ')' : sub));
        } else if (m === 'decode' || m === 'encode' || m === 'fromCharCode' || m === 'charCodeAt') parts.push(mark + m);
      }
      const inLoop = loop || LOOPS.has(n.type);
      for (const c of children(n)) visit(c, inLoop);
    };
    visit(fn.body, false);
    visiting.delete(name);
    const l = parts.filter((p, i) => i === 0 || p !== parts[i - 1]).join('+');
    labels.set(name, l);
    return l;
  };
  for (const name of cls.methods.keys()) label(name);
  for (const [k, v] of labels) if (!v) labels.set(k, 'other');
  return labels;
}

// Wszystkie metody klasy z dziedziczeniem (najbliższa definicja wygrywa).
function allMethods(classes, cls) {
  const out = new Map();
  for (let c = cls, guard = 0; c && guard < 20; c = c.superName ? classes.get(c.superName) : null, guard++) {
    for (const [k, v] of c.methods) if (!out.has(k)) out.set(k, { fn: v, owner: c.name });
  }
  return out;
}

// Pola serializacji w metodzie, w kolejności: odczyt (r) czytnik.x() z polem, do którego trafia wynik
// (this.pole = …, także przez warunek albo działanie), zapis (w) pisarz.x(…this.pole…), przekazanie (n)
// czytnika/pisarza do innej funkcji (stadion, stan dysku). Pola numerowane w kolejności użycia.
function serialization(fn, readerLabels, writerLabels) {
  const param = fn.params[0] && fn.params[0].type === 'Identifier' ? fn.params[0].name : null;
  if (!param) return null;
  const ops = [];
  let reads = 0;
  let writes = 0;
  let other = 0;
  const thisField = (n) => (n && n.type === 'MemberExpression' && n.object.type === 'ThisExpression' ? memberName(n) : null);
  const fieldIn = (n) => {
    let f = null;
    walk(n, (c) => { if (f) return false; f = thisField(c); return !f; });
    return f;
  };
  const visit = (node, target) => {
    const n = simplify(node);
    if (!n) return;
    if (n !== node) { visit(n, target); return; }
    if (isFunction(n) && n !== fn) return;
    if (n.type === 'AssignmentExpression' && thisField(n.left)) {
      visit(n.right, thisField(n.left));
      return;
    }
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && n.callee.object.name === param) {
      const m = memberName(n.callee);
      if (readerLabels.has(m) && n.arguments.length === 0) { ops.push({ kind: 'r', op: readerLabels.get(m), field: target }); reads++; }
      else if (writerLabels.has(m) && n.arguments.length > 0) { ops.push({ kind: 'w', op: writerLabels.get(m), field: n.arguments.map(fieldIn).find(Boolean) || null }); writes++; }
      else other++; // inne wywołanie na parametrze (np. pokój w apply): to nie metoda serializacji
    } else if (n.type === 'CallExpression' && n.arguments.some((a) => a.type === 'Identifier' && a.name === param)) {
      ops.push({ kind: 'n', op: 'nested', field: target });
    }
    for (const c of children(n)) visit(c, target);
  };
  visit(fn.body, null);
  const sig = (kinds) => {
    const fields = new Map();
    return ops.filter((x) => kinds.includes(x.kind)).map((x) => {
      if (x.field === null) return x.op;
      if (!fields.has(x.field)) fields.set(x.field, fields.size);
      return x.op + '>' + fields.get(x.field);
    }).join(' ');
  };
  return { reads, writes, other, readSig: sig('rn'), writeSig: sig('wn') };
}

// Metoda odczytu i zapisu klasy zdarzenia: odczyt ma przypisania this.pole = czytnik.x(), zapis wywołania
// pisarz.x(this.pole). Klasa bez pól: obie puste.
function eventIo(classes, cls, readerLabels, writerLabels) {
  let read = null;
  let write = null;
  for (const [name, { fn, owner }] of allMethods(classes, cls)) {
    if (owner !== cls.name) continue; // metody bazowej klasy zdarzeń (rzucają „missing implementation”)
    const s = serialization(fn, readerLabels, writerLabels);
    if (!s) continue;
    if (s.other > 0) continue;
    if (s.reads > 0 && s.writes === 0 && (!read || s.reads > read.reads)) read = { ...s, method: name };
    else if (s.writes > 0 && s.reads === 0 && (!write || s.writes > write.writes)) write = { ...s, method: name };
  }
  return {
    readMethod: read ? read.method : null,
    writeMethod: write ? write.method : null,
    read: read ? read.readSig : '',
    write: write ? write.writeSig : ''
  };
}

function analyzeSource(file, code, parse) {
  const ast = parse(code);
  const classes = collectClasses(ast);
  const reg = findRegistration(ast, classes);
  const reader = findIoClass(classes, DATAVIEW_GET);
  const writer = findIoClass(classes, DATAVIEW_SET);
  const readerLabels = reader ? ioLabels(reader, DATAVIEW_GET) : new Map();
  const writerLabels = writer ? ioLabels(writer, DATAVIEW_SET) : new Map();
  const events = reg.list.map((name, id) => ({ id, name, ...eventIo(classes, classes.get(name), readerLabels, writerLabels) }));
  // wszystkie funkcje pliku z odciskami (do dopasowania fizyki)
  const functions = [];
  walk(ast, (n) => { if (isFunction(n)) functions.push(n); });
  return {
    file, ast, classes, events, registration: reg.callee,
    reader: reader ? reader.name : null, writer: writer ? writer.name : null, readerLabels, writerLabels, functions
  };
}

function compareEvents(ours, theirs) {
  const rows = [];
  const n = Math.max(ours.events.length, theirs.events.length);
  for (let i = 0; i < n; i++) {
    const a = ours.events[i] || null;
    const b = theirs.events[i] || null;
    const row = { id: i, ours: a && a.name, theirs: b && b.name, status: 'same', details: [], read: a ? a.read : null, write: a ? a.write : null };
    if (!a) { row.status = 'added'; row.details.push('nowa klasa zdarzenia'); }
    else if (!b) { row.status = 'removed'; row.details.push('brak w nowym pliku'); }
    else {
      if (a.read !== b.read) row.details.push(`odczyt: [${a.read}] → [${b.read}]`);
      if (a.write !== b.write) row.details.push(`zapis: [${a.write}] → [${b.write}]`);
      if (row.details.length) row.status = 'changed';
    }
    rows.push(row);
  }
  return rows;
}

// Bigramy znaczników do podobieństwa (współczynnik Dice).
function bigrams(tokens) {
  const m = new Map();
  for (let i = 1; i < tokens.length; i++) {
    const k = tokens[i - 1] + ' ' + tokens[i];
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}
function dice(a, b) {
  let common = 0;
  let total = 0;
  for (const [k, v] of a) { total += v; if (b.has(k)) common += Math.min(v, b.get(k)); }
  for (const v of b.values()) total += v;
  return total ? (2 * common) / total : 0;
}

function numbersOf(tokens) {
  return tokens.filter((t) => t.startsWith('N:')).map((t) => Number(t.slice(2)));
}

// Liczby tylko w jednej z list (różnica multizbiorów).
function numberDiff(a, b) {
  const count = (list) => { const m = new Map(); for (const v of list) m.set(v, (m.get(v) || 0) + 1); return m; };
  const ca = count(a);
  const cb = count(b);
  const removed = [];
  const added = [];
  for (const [v, c] of ca) for (let i = (cb.get(v) || 0); i < c; i++) removed.push(v);
  for (const [v, c] of cb) for (let i = (ca.get(v) || 0); i < c; i++) added.push(v);
  return { removed, added };
}

function comparePhysics(ours, theirs, minSimilarity, physicsClasses) {
  const index = new Map();
  const theirsFp = theirs.functions.map((fn) => {
    const shape = fingerprint(fn, false);
    const exact = fingerprint(fn, true);
    const rec = { fn, shape, shapeHash: hash(shape), exactHash: hash(exact), numbers: numbersOf(exact), bigrams: null };
    if (!index.has(rec.shapeHash)) index.set(rec.shapeHash, []);
    index.get(rec.shapeHash).push(rec);
    return rec;
  });
  const results = [];
  for (const [cname, label] of Object.entries(physicsClasses)) {
    const cls = ours.classes.get(cname);
    if (!cls) { results.push({ cls: cname, label, missing: true, functions: [] }); continue; }
    const fns = [];
    if (cls.ctor) fns.push(['constructor', cls.ctor]);
    for (const [k, v] of cls.methods) fns.push([k, v]);
    for (const [k, v] of cls.statics) fns.push(['static ' + k, v]);
    const out = [];
    for (const [fname, fn] of fns) {
      const shape = fingerprint(fn, false);
      const exact = fingerprint(fn, true);
      const exactHash = hash(exact);
      const nums = numbersOf(exact);
      const cands = index.get(hash(shape)) || [];
      const r = { name: fname, tokens: shape.length };
      if (cands.some((c) => c.exactHash === exactHash)) r.status = 'same';
      else if (cands.length > 0) {
        // ten sam kształt, inne liczby: najmniejsza różnica
        let best = null;
        for (const c of cands) {
          const d = numberDiff(nums, c.numbers);
          const size = d.removed.length + d.added.length;
          if (!best || size < best.size) best = { ...d, size };
        }
        r.status = 'constants';
        r.removed = best.removed;
        r.added = best.added;
      } else {
        // brak pary: najbliższa podobna funkcja i jej liczby
        const bg = bigrams(shape);
        let best = null;
        for (const c of theirsFp) {
          if (Math.abs(c.shape.length - shape.length) > shape.length) continue;
          if (!c.bigrams) c.bigrams = bigrams(c.shape);
          const s = dice(bg, c.bigrams);
          if (!best || s > best.sim) best = { sim: s, c };
        }
        if (best && best.sim >= minSimilarity) {
          const d = numberDiff(nums, best.c.numbers);
          r.status = 'changed';
          r.similarity = Math.round(best.sim * 100) / 100;
          r.removed = d.removed;
          r.added = d.added;
        } else {
          r.status = 'unmatched';
          r.similarity = best ? Math.round(best.sim * 100) / 100 : 0;
        }
      }
      out.push(r);
    }
    results.push({ cls: cname, label, functions: out });
  }
  return results;
}

// Porównanie dwóch plików silnika (ścieżki).
function diffEngines(oursFile, theirsFile, options = {}) {
  return diffEngineSources(
    { file: oursFile, code: fs.readFileSync(oursFile, 'utf8') },
    { file: theirsFile, code: fs.readFileSync(theirsFile, 'utf8') },
    options
  );
}

// Porównanie kodu: { file, code } dla naszego i nowego silnika.
//   options.physics: { nazwaKlasyUNas: opis } (domyślnie PHYSICS), options.minSimilarity (0,6)
function diffEngineSources(oursSrc, theirsSrc, options = {}) {
  const parse = loadParser();
  const oursFile = oursSrc.file;
  const theirsFile = theirsSrc.file;
  const physicsClasses = options.physics || PHYSICS;
  const ours = analyzeSource(oursFile, oursSrc.code, parse);
  const theirs = analyzeSource(theirsFile, theirsSrc.code, parse);
  const events = compareEvents(ours, theirs);
  const physics = comparePhysics(ours, theirs, options.minSimilarity != null ? options.minSimilarity : 0.6, physicsClasses);
  const ioDiff = (a, b) => {
    // etykiety metod czytnika/pisarza: zbiory typów (nazwy metod są w każdym buildzie inne)
    const sa = new Set(a.values());
    const sb = new Set(b.values());
    return { onlyOurs: [...sa].filter((x) => !sb.has(x)).sort(), onlyTheirs: [...sb].filter((x) => !sa.has(x)).sort() };
  };
  const summary = {
    events: {
      ours: ours.events.length,
      theirs: theirs.events.length,
      same: events.filter((e) => e.status === 'same').length,
      changed: events.filter((e) => e.status === 'changed').length,
      added: events.filter((e) => e.status === 'added').length,
      removed: events.filter((e) => e.status === 'removed').length
    },
    physics: { same: 0, constants: 0, changed: 0, unmatched: 0, missingClasses: 0 }
  };
  for (const c of physics) {
    if (c.missing) summary.physics.missingClasses++;
    for (const f of c.functions) summary.physics[f.status]++;
  }
  return {
    ours: { file: oursFile, registration: ours.registration, reader: ours.reader, writer: ours.writer },
    theirs: { file: theirsFile, registration: theirs.registration, reader: theirs.reader, writer: theirs.writer },
    io: { reader: ioDiff(ours.readerLabels, theirs.readerLabels), writer: ioDiff(ours.writerLabels, theirs.writerLabels) },
    events,
    physicsClasses: Object.keys(physicsClasses),
    physics,
    summary
  };
}

function hasDifferences(result) {
  const s = result.summary;
  return s.events.changed + s.events.added + s.events.removed + s.physics.constants + s.physics.changed + s.physics.unmatched + s.physics.missingClasses > 0;
}

function report(result, verbose) {
  const lines = [];
  const s = result.summary;
  lines.push(`nasz:  ${result.ours.file} (rejestracja ${result.ours.registration}, czytnik ${result.ours.reader}, pisarz ${result.ours.writer})`);
  lines.push(`nowy:  ${result.theirs.file} (rejestracja ${result.theirs.registration}, czytnik ${result.theirs.reader}, pisarz ${result.theirs.writer})`);
  lines.push('');
  lines.push(`Klasy zdarzeń: nasz ${s.events.ours}, nowy ${s.events.theirs}; takie same ${s.events.same}, zmienione ${s.events.changed}, nowe ${s.events.added}, usunięte ${s.events.removed}`);
  for (const e of result.events) {
    if (e.status === 'same' && !verbose) continue;
    lines.push(`  #${e.id} ${e.ours || '-'} → ${e.theirs || '-'}: ${e.status}${e.details.length ? ' (' + e.details.join('; ') + ')' : ''}${verbose && e.status === 'same' ? ' [' + e.read + '] / [' + e.write + ']' : ''}`);
  }
  for (const [kind, d] of Object.entries(result.io)) {
    if (d.onlyOurs.length || d.onlyTheirs.length) {
      lines.push(`  typy metod (${kind === 'reader' ? 'czytnik' : 'pisarz'}): tylko nasz [${d.onlyOurs.join(', ')}], tylko nowy [${d.onlyTheirs.join(', ')}]`);
    }
  }
  lines.push('');
  const p = s.physics;
  lines.push(`Fizyka (funkcje klas ${result.physicsClasses.join(', ')}): takie same ${p.same}, inne stałe ${p.constants}, zmienione ${p.changed}, bez pary ${p.unmatched}${p.missingClasses ? ', brak klas ' + p.missingClasses : ''}`);
  for (const c of result.physics) {
    if (c.missing) { lines.push(`  ${c.cls} (${c.label}): brak klasy w naszym pliku`); continue; }
    const bad = c.functions.filter((f) => f.status !== 'same');
    if (!bad.length && !verbose) continue;
    lines.push(`  ${c.cls} (${c.label}): ${c.functions.length - bad.length}/${c.functions.length} takie same`);
    for (const f of verbose ? c.functions : bad) {
      let d = `    ${f.name}: ${f.status}`;
      if (f.similarity != null) d += ` (podobieństwo ${f.similarity})`;
      if (f.removed && (f.removed.length || f.added.length)) d += `; liczby tylko u nas [${f.removed.join(', ')}], tylko w nowym [${f.added.join(', ')}]`;
      lines.push(d);
    }
  }
  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const oursArg = args.find((a) => a.startsWith('--ours='));
  if (files.length !== 1) {
    console.error('użycie: node scripts/engine-diff.js <game-min-*.js> [--ours=haxball.js] [--json] [--verbose]');
    process.exitCode = 2;
    return;
  }
  const result = diffEngines(oursArg ? oursArg.slice(7) : DEFAULT_OURS, files[0]);
  if (!result.ours.registration || !result.theirs.registration) {
    console.error('nie znaleziono rejestracji klas zdarzeń w ' + (!result.ours.registration ? result.ours.file : result.theirs.file));
    process.exitCode = 2;
    return;
  }
  if (args.includes('--json')) process.stdout.write(JSON.stringify(result, null, 1) + '\n');
  else console.log(report(result, args.includes('--verbose')));
  process.exitCode = hasDifferences(result) ? 1 : 0;
}

if (require.main === module) main();

module.exports = { diffEngines, diffEngineSources, hasDifferences, report, fingerprint, collectClasses, loadParser, PHYSICS };
