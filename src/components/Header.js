import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { setMainMode } from "../slices/mainModeSlice";
import { DISCORD_INVITE_URL } from "./home/ApiTile";
import { showReplaysExp } from "./Home";
import { selectTrack } from "../slices/replaysSlice";
import { onPlainClick } from "../urlParams";

// Strony HBRA na pasku. Na telefonie zostają trzy pierwsze, a `TOOL_PAGES` są w menu „More”.
const PLAYER_PAGES = [
  { mode: 'home', label: 'Analyze' },
  { mode: 'replays', label: <><span className="v4-wide-only">Public replays</span><span className="v4-phone-only">Replays</span></> },
  { mode: 'racing', label: 'Racing' }
];

const TOOL_PAGES = [
  ...(DISCORD_INVITE_URL ? [{ mode: 'discord', label: 'Discord bot' }] : []),
  { mode: 'api', label: 'API' }
];

const REPO_URL = 'https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io';

// Menu „More”: `mode` = strona HBRA, `href` = link zewnętrzny w nowej karcie (z ikoną).
const MORE_GROUPS = [
  { items: TOOL_PAGES, phoneOnly: true },
  {
    label: 'About HBRA',
    items: [
      { mode: 'ratings', label: 'How ratings work' },
      { mode: 'changelog', label: "What's new", showVersion: true },
      { mode: 'privacy', label: 'Privacy' },
      { label: 'Help', href: REPO_URL + '#readme' },
      { label: 'Report a bug', href: REPO_URL + '/issues' },
      { label: 'Old version', href: 'https://kpias760.github.io/haxball-replay-analyzer.github.io/' }
    ]
  },
  {
    label: 'HaxBall sites',
    items: [
      { label: 'Play HaxBall', href: 'https://www.haxball.com/play' },
      { label: 'News', href: 'http://blog.haxball.com' },
      { label: 'Community', href: 'https://www.haxball.com/community' },
      { label: 'HaxRacing', href: 'https://haxracing.com' },
      { label: 'Stadium Editor', href: 'https://haxball-stadium-editor.github.io' }
    ]
  }
];

function Icon({ d, size = 14, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// Logo projektu, to samo co avatar bota Discord i ikony w public/ (hax.ico, icon-192.png, icon-512.png).
// Wpisane w kod, więc jest od pierwszej klatki.
function Logo() {
  return (
    <svg className="v4-logo" width="26" height="26" viewBox="0 0 1024 1024" aria-hidden="true">
      <defs>
        <pattern id="hbra-logo-grass" width="256" height="256" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="256" height="256" fill="#6f8b58" />
          <rect width="128" height="256" fill="#7b9763" />
        </pattern>
      </defs>
      <rect width="1024" height="1024" fill="url(#hbra-logo-grass)" />
      <path d="M512 0V1024" stroke="#c7e6bd" strokeWidth="26" />
      <circle cx="512" cy="512" r="424" fill="none" stroke="#c7e6bd" strokeWidth="26" />
      <circle cx="222" cy="512" r="176" fill="#e56e56" stroke="#10161a" strokeWidth="34" />
      <circle cx="802" cy="512" r="176" fill="#5689e5" stroke="#10161a" strokeWidth="34" />
      <circle cx="512" cy="512" r="286" fill="#fff" stroke="#10161a" strokeWidth="44" />
      <path d="M432 372L432 652L672 512Z" fill="#10161a" stroke="#10161a" strokeWidth="36" strokeLinejoin="round" />
    </svg>
  );
}

function Header() {

  const version = useSelector((state) => state.mainMode.version);
  const mainMode = useSelector((state) => state.mainMode.value);
  const dispatch = useDispatch();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef(null);
  const moreMenuRef = useRef(null);

  useEffect(() => {
    if (!moreOpen) return undefined;
    function onDocMouseDown(ev) {
      if (moreMenuRef.current && moreMenuRef.current.contains(ev.target)) return;
      if (moreBtnRef.current && moreBtnRef.current.contains(ev.target)) return;
      setMoreOpen(false);
    }
    function onDocKey(ev) {
      if (ev.key === 'Escape') {
        setMoreOpen(false);
        if (moreBtnRef.current) moreBtnRef.current.focus();
      }
    }
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKey);
    };
  }, [moreOpen]);

  // Pozycja menu to strona: klik zawsze ją otwiera, od początku (Public replays bez filtrów, Racing z listą torów).
  function openPage(mode) {
    return onPlainClick(() => {
      setMoreOpen(false);
      if (mode === 'replays') {
        showReplaysExp('latest');
        return;
      }
      if (mode === 'racing') dispatch(selectTrack(null));
      dispatch(setMainMode(mode));
    });
  }

  // „Analyze” to strona główna razem z odtwarzaczem i oknem Game Stats
  function isActive(mode) {
    return mainMode === mode || (mode === 'home' && mainMode === 'stats');
  }

  function pageLink({ mode, label, showVersion }, className = '') {
    const active = isActive(mode);
    return (
      <a
        key={mode}
        href={'#' + mode}
        className={(className + (active ? ' v4-nav-active' : '')).trim() || undefined}
        aria-current={active ? 'page' : undefined}
        onClick={openPage(mode)}
      >
        {label}
        {showVersion && <span className="v4-more-version">v{version}</span>}
      </a>
    );
  }

  const inMore = ['ratings', 'changelog', 'privacy'].includes(mainMode);
  const inMoreOnPhone = TOOL_PAGES.some(page => page.mode === mainMode);

  return (
    <>
      <header className="header v4-header">
        <div className="v4-header-brand">
          <a href="#home" className="v4-brand" onClick={openPage('home')} title="Haxball Replay Analyzer">
            <Logo />
            <span>HBRA</span>
          </a>
          <a
            href="#changelog"
            className={'v4-version' + (mainMode === 'changelog' ? ' v4-nav-active' : '')}
            title="Changelog"
            onClick={openPage('changelog')}
          >
            v{version}
          </a>
        </div>
        <nav className="v4-nav" aria-label="Main navigation">
          {PLAYER_PAGES.map(page => pageLink(page))}
          <span className="v4-nav-sep v4-wide-only" aria-hidden="true"></span>
          {TOOL_PAGES.map(page => pageLink(page, 'v4-wide-only'))}
        </nav>
        <button
          ref={moreBtnRef}
          type="button"
          className={'v4-more-btn' + (moreOpen ? ' is-open' : '') + (inMore ? ' has-active' : '') + (inMoreOnPhone ? ' has-active-phone' : '')}
          aria-label="More"
          aria-expanded={moreOpen}
          aria-controls="v4-more-menu"
          onClick={() => setMoreOpen(v => !v)}
        >
          <span className="v4-wide-only">More</span>
          <Icon className="v4-wide-only" d="M6 9l6 6l6 -6" />
          <Icon className="v4-phone-only" size={18} d="M4 6h16M4 12h16M4 18h16" />
        </button>
      </header>
      {moreOpen && (
        <nav ref={moreMenuRef} id="v4-more-menu" className="v4-more-menu" aria-label="More">
          {MORE_GROUPS.map(group => (
            <div key={group.label || 'tools'} className={'v4-more-group' + (group.phoneOnly ? ' v4-phone-only' : '')}>
              {group.label && <div className="v4-more-group-title">{group.label}</div>}
              {group.items.map(item => (
                item.mode ? pageLink(item) : (
                  <a key={item.href} href={item.href} target="_blank" rel="noreferrer" onClick={() => setMoreOpen(false)}>
                    {item.label}
                    <Icon className="v4-more-ext" d="M12 6H6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6M11 13l9 -9M15 4h5v5" />
                  </a>
                )
              ))}
            </div>
          ))}
        </nav>
      )}
    </>
  );
}

// Zamknięcie strony z menu: ten sam przycisk na każdej. Wraca na stronę główną albo do otwartej powtórki.
export function PageClose() {
  const dispatch = useDispatch();
  return (
    <button type="button" className="pageClose" onClick={() => dispatch(setMainMode('home'))}>
      Close
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
    </button>
  );
}

export default Header;
