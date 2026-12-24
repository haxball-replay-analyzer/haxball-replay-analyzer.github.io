import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { setMainMode } from "../slices/mainModeSlice";
import { DISCORD_INVITE_URL } from "./home/ApiTile";
import { showReplaysExp } from "./Home";
import { selectTrack } from "../slices/replaysSlice";
import { onPlainClick } from "../urlParams";

const EXTERNAL_GROUPS = [
  {
    label: 'HaxBall',
    items: [
      { label: 'Play HaxBall', href: 'https://www.haxball.com/play' },
      { label: 'News', href: 'http://blog.haxball.com' },
      { label: 'Community', href: 'https://www.haxball.com/community' }
    ]
  },
  {
    label: 'Ecosystem',
    items: [
      { label: 'HaxRacing', href: 'https://haxracing.com' },
      { label: 'Stadium Editor', href: 'https://haxball-stadium-editor.github.io' }
    ]
  },
  {
    label: 'Project',
    items: [
      ...(DISCORD_INVITE_URL ? [{ label: 'Discord bot', mode: 'discord' }] : []),
      { label: 'Help', href: 'https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io#readme' },
      { label: 'Report Bugs', href: 'https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io/issues' },
      { label: 'Old version', href: 'https://kpias760.github.io/haxball-replay-analyzer.github.io/' }
    ]
  }
];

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
  const [linksOpen, setLinksOpen] = useState(false);
  const linksBtnRef = useRef(null);
  const linksMenuRef = useRef(null);
  const navRef = useRef(null);

  useEffect(() => {
    if (!linksOpen) return undefined;
    function onDocMouseDown(ev) {
      if (linksMenuRef.current && linksMenuRef.current.contains(ev.target)) return;
      if (linksBtnRef.current && linksBtnRef.current.contains(ev.target)) return;
      setLinksOpen(false);
    }
    function onDocKey(ev) {
      if (ev.key === 'Escape') {
        setLinksOpen(false);
        if (linksBtnRef.current) linksBtnRef.current.focus();
      }
    }
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKey);
    };
  }, [linksOpen]);

  // Telefon: menu przewija się w bok, więc pokazujemy w nim otwartą stronę.
  useEffect(() => {
    const nav = navRef.current;
    const link = nav && nav.querySelector('.v4-nav-active');
    if (link) nav.scrollLeft = link.offsetLeft - nav.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
  }, [mainMode]);

  // Pozycja menu to strona: klik zawsze ją otwiera, od początku (Public replays bez filtrów, Racing z listą torów).
  function openPage(mode) {
    return onPlainClick(() => {
      setLinksOpen(false);
      if (mode === 'replays') {
        showReplaysExp('latest');
        return;
      }
      if (mode === 'racing') dispatch(selectTrack(null));
      dispatch(setMainMode(mode));
    });
  }

  function navLink(mode, label) {
    // „Analyze” to strona główna razem z odtwarzaczem i oknem Game Stats
    const active = mainMode === mode || (mode === 'home' && mainMode === 'stats');
    return (
      <a href={'#' + mode} className={active ? 'v4-nav-active' : undefined} aria-current={active ? 'page' : undefined} onClick={openPage(mode)}>
        {label}
      </a>
    );
  }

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
        <nav ref={navRef} className="v4-nav" aria-label="Main navigation">
          {navLink('home', 'Analyze')}
          {navLink('replays', 'Public replays')}
          {navLink('racing', 'Racing')}
          {navLink('api', 'API')}
          {navLink('ratings', 'Ratings')}
          {navLink('privacy', 'Privacy')}
        </nav>
        <button
          ref={linksBtnRef}
          type="button"
          className={'v4-links-btn' + (linksOpen ? ' is-open' : '') + (mainMode === 'discord' ? ' v4-nav-active' : '')}
          aria-expanded={linksOpen}
          aria-haspopup="menu"
          onClick={() => setLinksOpen(v => !v)}
        >
          Links ▾
        </button>
      </header>
      {linksOpen && (
        <div ref={linksMenuRef} className="v4-links-menu" role="menu" aria-label="Links">
          {EXTERNAL_GROUPS.map(group => (
            <div key={group.label} className="v4-links-group">
              <div className="v4-links-group-title">{group.label}</div>
              {group.items.map(item => (
                item.mode ? (
                  <a key={item.mode} href={'#' + item.mode} role="menuitem" onClick={openPage(item.mode)}>
                    {item.label}
                  </a>
                ) : (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    role="menuitem"
                    onClick={() => setLinksOpen(false)}
                  >
                    {item.label}
                  </a>
                )
              ))}
            </div>
          ))}
        </div>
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
