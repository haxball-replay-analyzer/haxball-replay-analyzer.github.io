// Generator syntetycznych powtórek .hbr2 do testów dekodera (TD-049, B-19, decyzja 38).
//
//   node scripts/make-synthetic-replays.js            zapisuje wszystkie próbki do test/fixtures/synthetic/
//   node scripts/make-synthetic-replays.js --check    porównuje bajty z plikami w repo (kod wyjścia 1 = różnica)
//   node scripts/make-synthetic-replays.js classic    tylko wybrane scenariusze (nazwy plików bez .hbr2)
//   npm run synthetic [-- --check]                    to samo przez npm
//
// Próbki są w repo, więc testy (i CI) generatora nie uruchamiają. Generator jest deterministyczny: ten sam
// scenariusz daje ten sam plik bajt w bajt (fizyka z haxball.js, kompresja pako z package-lock.json).
// Po zmianie fizyki w haxball.js albo wersji pako próbki mogą wyjść inne: wtedy --check pokaże różnicę.
//
// Jak powstaje plik: pokój HaxBalla (klasa fa z @hbra/replay-core/haxball) dostaje akcje takie, jakie wysyła
// pokój bez przeglądarki (headless): wejście i wyjście gracza, drużyna, start i stop meczu, stadion, klawisze
// gracza, pozycja i prędkość dysku (setDiscProperties). W każdym ticku najpierw akcje, potem krok fizyki,
// tak jak czyta je odtwarzacz (Jb.C). Zapis ma ten sam układ co nagrywanie w kliencie HaxBall (klasa ac
// w src/game2.js, wersja 3): "HBR2", wersja, liczba ticków, potem deflateRaw z: liczba i lista znaczników
// goli, stan pokoju na starcie (fa.ga), zdarzenia (odstęp w tickach, nadawca, akcja).
// Generator używa klas HaxBalla (haxball.js nie jest na licencji MIT, patrz README); próbki nie mają
// prawdziwych graczy ani czatu.
//
// Czas w scenariuszu: r.to(t) wykonuje kroki fizyki, aż minie t ticków od początku nagrania. Akcja dodana
// w chwili t działa przed tickiem t + 1, więc klawisz kopnięcia w chwili t daje kopnięcie w ticku t + 1.
// Oczekiwane wyniki są w test/decoder.test.js („syntetyczne powtórki”), wyprowadzone z tych chwil
// i z definicji statystyk, nie z wyniku dekodera.
'use strict';
const fs = require('fs');
const path = require('path');
const pako = require('pako');

const OUT_DIR = path.join(__dirname, '..', 'test', 'fixtures', 'synthetic');
const KICK = 16;
const UP = 1;
const DOWN = 2;
const LEFT = 4;
const RIGHT = 8;

async function main() {
  const hx = await import('@hbra/replay-core/haxball');
  const { fa, h, w, m, kc, p, oa, S, Ma, La, Ga, ob, qa, Y } = hx;
  kc.fj();
  const RED = p.fa;
  const BLUE = p.xa;

  // Stadion jak Classic (bramki na x = ±370, słupki y = ±64), ale własny (zapisany w pliku, nie numer
  // wbudowanej mapy), więc można zmienić nazwę i fizykę.
  function stadium(name, change, size) {
    const s = new h();
    const [width, height, bgW, bgH, goal, kickOff] = size || [420, 200, 370, 170, 64, 75];
    s.ad(name, width, height, bgW, bgH, goal, kickOff);
    if (change) change(s);
    return s;
  }

  function newRoom(st) {
    const room = new fa();
    room.jc = 'HBRA synthetic';
    room.S = st;
    return room;
  }

  // Steruje pokojem; z record = true zapisuje akcje i znaczniki goli od chwili utworzenia.
  function driver(room, record) {
    const ev = w.ha(16384);
    const mk = w.ha(256);
    let tick = 0;
    let lastEv = 0;
    let lastMk = 0;
    let markers = 0;
    if (record) {
      mk.Ub(0); // liczba znaczników, uzupełniana w finish()
      room.ga(ev);
      room.km((kind) => {
        mk.lb(tick - lastMk);
        mk.l(kind);
        markers++;
        lastMk = tick;
      });
    }
    const r = {
      room,
      act(a, from = 0) {
        a.P = from;
        a.apply(room);
        if (record) {
          ev.lb(tick - lastEv);
          lastEv = tick;
          ev.Ub(a.P);
          m.lj(a, ev);
        }
        return r;
      },
      to(t) {
        if (t < tick) throw new Error(`chwila ${t} już minęła (jest ${tick})`);
        while (tick < t) {
          tick++;
          room.C(1);
        }
        return r;
      },
      join(id, name) { return r.act(oa.la(id, name, 'pl', null)); },
      leave(id) { return r.act(Y.la(id, null, false)); },
      team(id, team) { return r.act(S.la(id, team)); },
      start() { return r.act(new Ma()); },
      stop() { return r.act(new La()); },
      stadium(st) { return r.act(qa.la(st)); },
      input(id, bits) {
        const a = new Ga();
        a.input = bits;
        return r.act(a, id);
      },
      // pozycja, prędkość i grawitacja dysku: gracza (po id) albo dysku gry (po indeksie, 0 = piłka)
      disc(isPlayer, idx, props) {
        const a = new ob();
        a.ze = idx;
        a.Sm = isPlayer;
        a.Ka = ['x', 'y', 'xspeed', 'yspeed', 'xgravity', 'ygravity', 'radius', 'bCoef', 'invMass', 'damping'].map((k) => (k in props ? props[k] : null));
        a.Rc = [null, null, null];
        return r.act(a);
      },
      player(id, x, y) { return r.disc(true, id, { x, y, xspeed: 0, yspeed: 0 }); },
      ball(x, y, more) { return r.disc(false, 0, { x, y, xspeed: 0, yspeed: 0, ...more }); },
      // klawisz kopnięcia w chwili t, puszczony w chwili t + 1: kopnięcie w ticku t + 1
      kick(id, t) { return r.to(t).input(id, KICK).to(t + 1).input(id, 0); },
      // version: numer wersji w nagłówku (zapis zawsze w układzie wersji 3; inna liczba tylko dla
      // próbki nieobsługiwanej wersji, B-12)
      finish(version = 3) {
        mk.o.setUint16(0, markers, mk.Sa);
        mk.Vb(ev.Sb());
        const z = pako.deflateRaw(mk.Sb());
        const out = w.ha(z.byteLength + 32);
        out.Og('HBR2');
        out.tb(version);
        out.tb(tick);
        out.Vb(z);
        return Buffer.from(out.Sb());
      },
    };
    return r;
  }

  const record = (room) => driver(room, true);

  const scenarios = {
    // Podanie i gol z asystą, gol samobójczy, kopnięcie rywala zrywa łańcuch podań.
    classic() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'Red1').join(2, 'Red2').join(3, 'Blue1');
      r.team(1, RED).team(2, RED).team(3, BLUE).start();
      // akcja 1 (rozpoczyna Red): Red1 podaje w górę (kopnięcie w ticku 12), Red2 strzela z x = 250 (tick 32)
      r.to(10).player(3, -300, 150).player(2, -300, -150).player(1, 0, 27);
      r.kick(1, 11);
      r.to(30).ball(250, 0).player(2, 223, 0).player(1, -300, -150);
      r.kick(2, 31);
      // gol Red2 w ticku 59; wznowienie po 150 tickach (tick 209), rozpoczyna Blue
      // akcja 2: Blue1 z rozpoczęcia kopie we własną bramkę (tick 222)
      r.to(220).player(1, -300, -150).player(2, -300, 150).player(3, -27, 0);
      r.kick(3, 221);
      // gol samobójczy w ticku 356; wznowienie w ticku 506, znów rozpoczyna Blue
      // akcja 3: Blue1 (tick 522), Red1 (532), Blue1 (542), Red2 (552), każde kopnięcie w górę
      r.to(520).player(1, -300, -150).player(2, -300, 150).player(3, 0, 27);
      r.kick(3, 521);
      r.to(530).ball(0, -60).player(1, 0, -33).player(3, 300, 150);
      r.kick(1, 531);
      r.to(540).ball(100, 60).player(3, 100, 87).player(1, -300, -150);
      r.kick(3, 541);
      r.to(550).ball(-100, 60).player(2, -100, 87).player(3, 300, 150);
      r.kick(2, 551);
      r.to(560).stop();
      return r.to(570);
    },

    // Tryb „space” (bCoef gracza > 1): dotknięcia zamiast kopnięć, gol z asystą, gol samobójczy.
    space() {
      const r = record(newRoom(stadium('Synthetic Space', (s) => { s.ge.m = 2; })));
      r.join(1, 'A1').join(2, 'A2').join(3, 'B1');
      r.team(1, RED).team(2, RED).team(3, BLUE).start();
      // piłka rusza w ticku 11 (mecz w toku od ticku 12), gracze daleko od niej
      r.to(10).player(1, -300, -150).player(2, -300, 150).player(3, 300, 150).ball(0, 0, { xspeed: 0.5 });
      // akcja 1: dotknięcie A1 w ticku 21, A2 w ticku 31 (środki dokładnie 25 px od piłki: 15 + 10)
      r.to(20).ball(0, 0).player(1, -25, 0);
      r.to(21).player(1, -300, -150);
      r.to(30).ball(300, 0).player(2, 275, 0);
      // piłka leci do bramki Blue z prędkością 3: gol w ticku 58
      r.to(31).player(2, -300, 150).ball(300, 0, { xspeed: 3 });
      // wznowienie w ticku 208, rozpoczyna Blue; piłka rusza w ticku 221 (mecz w toku od ticku 222)
      r.to(220).ball(330, 0, { xspeed: 0.001 });
      // akcja 2: dotknięcie B1 w ticku 231, piłka leci do bramki Blue: gol samobójczy w ticku 246
      r.to(230).ball(330, 0).player(3, 305, 0);
      r.to(231).player(3, 300, 150).ball(330, 0, { xspeed: 3 });
      r.to(260).stop();
      return r.to(270);
    },

    // Nazwa „real soccer” i tłumienie piłki 0,97 (zasięg kopnięcia ok. 167 px), potem grawitacja piłki.
    'real-soccer-damping'() {
      const r = record(newRoom(stadium('Synthetic Real Soccer', (s) => { s.F[0].Ca = 0.97; })));
      r.join(1, 'A').join(2, 'B');
      r.team(1, RED).team(2, BLUE).start();
      // akcja 1: kopnięcie z rozpoczęcia (x = 0, 370 px do bramki) w ticku 12: niecelne
      r.to(10).player(2, -300, 150).player(1, -27, 0);
      r.kick(1, 11);
      // kopnięcie z x = 250 (120 px do bramki) w ticku 102: celne, gol w ticku 143
      r.to(100).ball(250, 0).player(1, 223, 0);
      r.kick(1, 101);
      // wznowienie w ticku 293, rozpoczyna Blue
      // akcja 2: grawitacja piłki w dół (0,2 px/tick²), kopnięcie z x = 250 w ticku 302 (grawitacja rusza piłkę już w ticku 301): tor mija słupek
      r.to(300).ball(250, 0, { xgravity: 0, ygravity: 0.2 }).player(1, 223, 0).player(2, -300, -150);
      r.kick(1, 301);
      r.to(360).stop();
      return r.to(370);
    },

    // Dwóch graczy z tym samym nickiem naraz („Twin” i „Twin (2)”), potem ponowne wejście pierwszego.
    'same-nick'() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'Twin').join(2, 'Twin');
      r.team(1, RED).team(2, BLUE).start();
      // akcja 1: Twin (id 1) z rozpoczęcia w ticku 12, gol w ticku 146
      r.to(10).player(2, 300, 150).player(1, -27, 0);
      r.kick(1, 11);
      // wznowienie w ticku 296, rozpoczyna Blue; akcja 2: Twin (id 2) w ticku 322, gol w ticku 456
      r.to(320).player(1, -300, 150).player(2, 27, 0);
      r.kick(2, 321);
      // id 1 wychodzi, wraca jako id 3 (w pokoju jest tylko „Twin (2)”), idzie do Red
      r.to(470).leave(1);
      r.to(480).join(3, 'Twin').team(3, RED);
      // wznowienie w ticku 606, rozpoczyna Red; akcja 3: Twin (id 3) w ticku 622, gol w ticku 756
      r.to(620).player(2, 300, -150).player(3, -27, 0);
      r.kick(3, 621);
      r.to(770).stop();
      return r.to(780);
    },

    // Dwa mecze: zmiana stadionu, zamiana drużyn i nowy gracz między meczami.
    'two-matches'() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'P').join(2, 'Q');
      r.team(1, RED).team(2, BLUE).start();
      // mecz 1: P z rozpoczęcia w ticku 12, gol w ticku 146
      r.to(10).player(2, 300, 150).player(1, -27, 0);
      r.kick(1, 11);
      r.to(300).stop();
      // między meczami: stadion „Synthetic Big” (bramki na x = ±550), wchodzi R, drużyny zamienione
      r.to(305).stadium(stadium('Synthetic Big', null, [600, 270, 550, 240, 80, 80]));
      r.to(306).join(3, 'R');
      r.to(307).team(1, BLUE).team(2, RED).team(3, RED);
      r.to(310).start();
      // mecz 2 (rozpoczyna Red): Q podaje w górę w ticku 322, R strzela z x = 450 w ticku 332, gol w ticku 354
      r.to(320).player(1, -300, 150).player(3, -300, -150).player(2, 0, 27);
      r.kick(2, 321);
      r.to(330).ball(450, 0).player(3, 423, 0).player(2, -300, -150);
      r.kick(3, 331);
      r.to(500).stop();
      return r.to(510);
    },

    // Nagranie zaczyna się w trakcie meczu: przy 1:0 w grze, piłka już leci do bramki.
    'mid-match'() {
      const room = newRoom(stadium('Synthetic Classic'));
      const pre = driver(room, false); // przed nagraniem: nic nie trafia do pliku
      pre.join(1, 'A').join(2, 'B');
      pre.team(1, RED).team(2, BLUE).start();
      pre.to(10).player(2, 300, 150).player(1, -27, 0);
      pre.kick(1, 11); // gol A w ticku 146 (1:0 w grze), wznowienie w ticku 296, rozpoczyna Blue
      pre.to(310).player(1, -300, 150).player(2, -27, 0);
      pre.kick(2, 311); // B kopie we własną bramkę w ticku 312, piłka doleci w ticku 446
      pre.to(320);
      const r = record(room); // nagranie od chwili 320 (dalej czas od początku nagrania)
      // gol samobójczy B w ticku 126 nagrania: w nagraniu nikt nie kopnął, strzelec nieznany
      // wznowienie w ticku 276, rozpoczyna Blue; akcja 2: B wpycha piłkę ciałem do bramki Red (bez kopnięcia)
      r.to(290).ball(-330, 0).player(2, -300, 0).player(1, 300, 150);
      r.input(2, LEFT);
      r.to(350).input(2, 0);
      // akcja 3 (rozpoczyna Red): A z rozpoczęcia w ticku 602, gol w ticku 736
      r.to(600).player(2, 300, 150).player(1, -27, 0);
      r.kick(1, 601);
      r.to(750).stop();
      return r.to(760);
    },

    // TD-046: strzelec = ostatni dotykający piłki. Kontakt ciała: środki dokładnie 25 px od siebie (15 + 10),
    // piłka stoi, więc kontakt jest w ticku po ustawieniu, a piłka i gracz się nie ruszają.
    'own-goal'() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'A').join(2, 'B').join(3, 'D');
      r.team(1, RED).team(2, RED).team(3, BLUE).start();
      // akcja 1 (rozpoczyna Red): A podaje w górę (kopnięcie w ticku 12), B dotyka piłki ciałem w ticku 31,
      // potem piłka leci do bramki Blue z prędkością 3: gol B w ticku 58 z asystą A (dawniej strzelec A)
      r.to(10).player(3, 300, 150).player(2, -300, -150).player(1, 0, 27);
      r.kick(1, 11);
      r.to(30).ball(300, 0).player(2, 275, 0).player(1, -300, 150);
      r.to(31).player(2, -300, -150).ball(300, 0, { xspeed: 3 });
      // wznowienie w ticku 208, rozpoczyna Blue; akcja 2: D kopie w dół z rozpoczęcia (tick 222),
      // A kopie z x = 250 na wysokości y = 100, obok słupka (niecelne, tick 242), D dotyka piłki ciałem
      // w ticku 261, piłka leci do jego bramki: gol samobójczy D w ticku 288 (dawniej strzelec A)
      r.to(220).player(1, -300, 150).player(2, -300, -150).player(3, 0, -27);
      r.kick(3, 221);
      r.to(240).ball(250, 100).player(1, 223, 100).player(3, 300, -150);
      r.kick(1, 241);
      r.to(260).ball(300, 0).player(3, 325, 0).player(1, -300, 150);
      r.to(261).player(3, 300, -150).ball(300, 0, { xspeed: 3 });
      r.to(300).stop();
      return r.to(310);
    },

    // B-27: obrona = pierwsze dotknięcie piłki przez drużynę broniącą po celnym strzale; gol bez kolejnego
    // dotknięcia kasuje obronę (rykoszet), a gol zostaje strzelcowi.
    saves() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'A').join(2, 'D');
      r.team(1, RED).team(2, BLUE).start();
      // akcja 1: A strzela z rozpoczęcia (tick 12, celny); D dotyka piłki w ticku 51 (obrona), piłka wraca
      r.to(10).player(2, 300, 150).player(1, -27, 0);
      r.kick(1, 11);
      r.to(50).ball(330, 0).player(2, 330, -25).player(1, -300, 150);
      r.to(51).player(2, 300, 150).ball(330, 0, { xspeed: -3 });
      // A strzela z x = 250 (tick 102, celny); D dotyka piłki w ticku 111, piłka i tak wpada: gol A w ticku 126
      r.to(100).ball(250, 0).player(1, 223, 0);
      r.kick(1, 101);
      r.to(110).ball(330, 0).player(2, 330, -25).player(1, -300, 150);
      r.to(111).player(2, 300, 150).ball(330, 0, { xspeed: 3 });
      r.to(150).stop();
      return r.to(160);
    },

    // B-25: odbiorca podania i przechwyt (rywal dotknął piłki między podaniem a odbiorem).
    receiver() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'A').join(2, 'B').join(3, 'C').join(4, 'D');
      r.team(1, RED).team(2, RED).team(3, RED).team(4, BLUE).start();
      // podanie 1: A kopie w górę z rozpoczęcia (tick 12), D (rywal) dotyka piłki w ticku 21, B kopie w ticku 32
      r.to(10).player(4, 300, 150).player(2, -300, -150).player(3, -300, 150).player(1, 0, 27);
      r.kick(1, 11);
      r.to(20).ball(0, -100).player(4, 0, -125).player(1, -150, 150);
      r.to(21).player(4, 300, 150);
      r.to(30).player(2, 0, -73);
      r.kick(2, 31);
      // podanie 2: po kopnięciu B (tick 32) C dotyka piłki w ticku 51, A kopie w górę w ticku 62
      r.to(50).ball(100, 0).player(3, 75, 0).player(2, -300, -150);
      r.to(51).player(3, -300, 150).player(1, 100, 27);
      r.kick(1, 61);
      // podanie 3: po kopnięciu A (tick 62) B dotyka piłki w ticku 71 i kopie ją w górę w ticku 82
      r.to(70).ball(-100, 0).player(2, -100, 25).player(1, -150, 150);
      r.kick(2, 81);
      r.to(100).stop();
      return r.to(110);
    },

    // Mapa treningowa 800 × 500 bez ścian dla aut i bez bramek: jeden gracz jeździ w kółko klawiszami (prostokąt:
    // 180 ticków w prawo, 120 w dół, 180 w lewo, 120 w górę; 4 okrążenia po 600 ticków = 10 s). Tak wyglądała
    // jazda solo na mapach treningowych, które rdzeń brał za wyścig (wspólny skrót geometrii sha256("[]")).
    // Bez setDiscProperties w trakcie jazdy: rdzeń traktuje je jak teleport i przerywa pętlę.
    'no-walls'() {
      const r = record(newRoom(stadium('Synthetic Training', (s) => { s.tc = []; }, [800, 500, 750, 450, 64, 75])));
      r.join(1, 'Solo');
      r.team(1, RED).start();
      r.to(10).player(1, 0, -150);
      let t = 10;
      for (let lap = 0; lap < 4; lap++) {
        for (const [bits, len] of [[RIGHT, 180], [DOWN, 120], [LEFT, 180], [UP, 120]]) {
          r.to(t).input(1, bits);
          t += len;
        }
      }
      r.to(t).input(1, 0);
      r.to(t + 60).stop();
      return r.to(t + 70);
    },

    // B-12: plik z wersją 4 w nagłówku (HaxBall zna dziś wersje 1–3). Treść jak w wersji 3: krótki mecz
    // z jednym kopnięciem; dekoder ma odrzucić plik po samym numerze wersji (kod 'unsupported_version').
    'unknown-version'() {
      const r = record(newRoom(stadium('Synthetic Classic')));
      r.join(1, 'A').join(2, 'B');
      r.team(1, RED).team(2, BLUE).start();
      r.to(10).player(2, 300, 150).player(1, -27, 0);
      r.kick(1, 11);
      r.to(60).stop();
      r.to(70);
      return { finish: () => r.finish(4) };
    },
  };

  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const names = args.filter((a) => !a.startsWith('--'));
  for (const n of names) if (!scenarios[n]) throw new Error(`nieznany scenariusz: ${n}`);
  let differ = 0;
  if (!check) fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const name of names.length ? names : Object.keys(scenarios)) {
    const bytes = scenarios[name]().finish();
    const file = path.join(OUT_DIR, name + '.hbr2');
    if (check) {
      const same = fs.existsSync(file) && Buffer.compare(fs.readFileSync(file), bytes) === 0;
      if (!same) differ++;
      console.log(`${same ? 'bez zmian' : 'RÓŻNICA '} ${name}.hbr2 (${bytes.length} B)`);
    } else {
      fs.writeFileSync(file, bytes);
      console.log(`zapisano ${path.relative(process.cwd(), file)} (${bytes.length} B)`);
    }
  }
  if (differ) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
