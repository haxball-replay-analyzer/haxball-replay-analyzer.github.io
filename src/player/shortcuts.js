// Skróty klawiszowe odtwarzacza (B-36), kod HBRA, MIT.
//
//   spacja        pauza / odtwarzanie
//   ← / →         5 s wstecz / naprzód
//   , / .         klatka (tick) wstecz / naprzód, tylko w pauzie
//
// Nie działają w polach tekstowych (input, textarea, select, contenteditable) ani z Ctrl/Alt/Cmd.
// shortcutAction(event) jest czyste (bez DOM): game2.js wykonuje akcję na odtwarzaczu.

export var SEEK_SECONDS = 5;

// pola, które same obsługują te klawisze (także suwak i pole wyboru: strzałki, spacja)
export function isTypingTarget(target) {
  if (null == target) return false;
  if (target.isContentEditable) return true;
  var tag = target.tagName ? String(target.tagName).toUpperCase() : '';
  return 'INPUT' === tag || 'TEXTAREA' === tag || 'SELECT' === tag;
}

// { type: 'toggle' } | { type: 'seek', seconds } | { type: 'step', ticks } | null
export function shortcutAction(e) {
  if (null == e || e.ctrlKey || e.altKey || e.metaKey) return null;
  if (isTypingTarget(e.target)) return null;
  var key = e.key, code = e.code;
  if (' ' === key || 'Spacebar' === key || 'Space' === code) return e.repeat ? null : { type: 'toggle' };
  if ('ArrowLeft' === key) return { type: 'seek', seconds: -SEEK_SECONDS };
  if ('ArrowRight' === key) return { type: 'seek', seconds: SEEK_SECONDS };
  if (e.shiftKey) return null;
  if (',' === key) return { type: 'step', ticks: -1 };
  if ('.' === key) return { type: 'step', ticks: 1 };
  return null;
}

// Wykonuje akcję na odtwarzaczu: player = { isPlaying(), togglePlay(), currentTick(), seekTick(tick) }.
// Zwraca true, gdy klawisz został obsłużony (wtedy strona woła preventDefault).
export function runShortcut(action, player) {
  if (null == action || null == player) return false;
  switch (action.type) {
    case 'toggle':
      player.togglePlay();
      return true;
    case 'seek':
      player.seekTick(player.currentTick() + Math.round(action.seconds * 60));
      return true;
    case 'step':
      if (player.isPlaying()) return true; // tylko w pauzie; klawisz i tak nie przewija strony
      player.seekTick(player.currentTick() + action.ticks);
      return true;
  }
  return false;
}
