import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { setMainMode, setPrivacyOpen, setRatingsInfoOpen } from "../slices/mainModeSlice";
import RatingsInfo from "./RatingsInfo";
import { DISCORD_INVITE_URL } from "./home/ApiTile";
import { showReplaysExp } from "./Home";
import { setAddress } from "../urlParams";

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
  const ratingsInfoOpen = useSelector((state) => state.mainMode.ratingsInfoOpen);
  const privacyOpen = useSelector((state) => state.mainMode.privacyOpen);
  const dispatch = useDispatch();
  const [linksOpen, setLinksOpen] = useState(false);
  const linksBtnRef = useRef(null);
  const linksMenuRef = useRef(null);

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

  // Adres z #privacy albo #ratings otwiera okno od razu (mainModeSlice); po zamknięciu kotwica znika,
  // żeby odświeżenie go nie otwierało.
  function clearHash(hash) {
    if (window.location.hash === hash) {
      setAddress(`${window.location.pathname}${window.location.search}`, { state: window.history.state });
    }
  }

  function closeOverlays() {
    setLinksOpen(false);
    if (ratingsInfoOpen) {
      dispatch(setRatingsInfoOpen(false));
      clearHash('#ratings');
    }
    if (privacyOpen) {
      dispatch(setPrivacyOpen(false));
      clearHash('#privacy');
    }
  }

  function goHome(ev) {
    ev.preventDefault();
    closeOverlays();
    dispatch(setMainMode('home'));
  }

  function openPublicReplays(ev) {
    ev.preventDefault();
    closeOverlays();
    if (mainMode === 'replays') {
      dispatch(setMainMode('home'));
    } else {
      showReplaysExp('latest');
    }
  }

  function openPrivacy(ev) {
    ev.preventDefault();
    setLinksOpen(false);
    if (ratingsInfoOpen) {
      dispatch(setRatingsInfoOpen(false));
      clearHash('#ratings');
    }
    dispatch(setPrivacyOpen(true));
  }

  function openRatingsInfo(ev) {
    ev.preventDefault();
    setLinksOpen(false);
    if (privacyOpen) {
      dispatch(setPrivacyOpen(false));
      clearHash('#privacy');
    }
    dispatch(setRatingsInfoOpen(true));
  }

  // Podstrona z menu „Links” (bot Discord): klik zawsze ją otwiera.
  function openMode(mode) {
    return function (ev) {
      ev.preventDefault();
      closeOverlays();
      dispatch(setMainMode(mode));
    };
  }

  // U4: tryb główny `racing` (tory i rekordy, B-41); B-16: podstrona API. Drugi klik wraca na stronę główną.
  function toggleMode(mode) {
    return function (ev) {
      ev.preventDefault();
      closeOverlays();
      dispatch(setMainMode(mainMode === mode ? 'home' : mode));
    };
  }

  return (
    <>
      <header className="header v4-header">
        <div className="v4-header-brand">
          <a href="#home" className="v4-brand" onClick={goHome} title="Haxball Replay Analyzer">
            <Logo />
            <span>HBRA</span>
          </a>
          <a
            href="#changelog"
            className={'v4-version' + (mainMode === 'changelog' ? ' v4-nav-active' : '')}
            title="Changelog"
            onClick={toggleMode('changelog')}
          >
            v{version}
          </a>
        </div>
        <nav className="v4-nav" aria-label="Main navigation">
          <a href="#home" className={mainMode === 'home' && !ratingsInfoOpen && !privacyOpen ? 'v4-nav-active' : undefined} onClick={goHome}>
            Analyze
          </a>
          <a href="#replays" className={mainMode === 'replays' ? 'v4-nav-active' : undefined} onClick={openPublicReplays}>
            Public replays
          </a>
          <a href="#racing" className={mainMode === 'racing' ? 'v4-nav-active' : undefined} onClick={toggleMode('racing')}>
            Racing
          </a>
          <a href="#api" className={mainMode === 'api' ? 'v4-nav-active' : undefined} onClick={toggleMode('api')}>
            API
          </a>
          <a href="#ratings" className={ratingsInfoOpen ? 'v4-nav-active' : undefined} onClick={openRatingsInfo}>
            Ratings
          </a>
          <a href="#privacy" className={privacyOpen ? 'v4-nav-active' : undefined} onClick={openPrivacy}>
            Privacy
          </a>
        </nav>
        <button
          ref={linksBtnRef}
          type="button"
          className={'v4-links-btn' + (linksOpen ? ' is-open' : '')}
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
                  <a key={item.mode} href={'#' + item.mode} role="menuitem" onClick={openMode(item.mode)}>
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
      {ratingsInfoOpen && <RatingsInfo onClose={() => { dispatch(setRatingsInfoOpen(false)); clearHash('#ratings'); }} />}
      {privacyOpen && <PrivacyInfo onClose={() => { dispatch(setPrivacyOpen(false)); clearHash('#privacy'); }} />}
    </>
  );
}

// Decyzja 4: podstrona „Privacy”. Okno nad każdym widokiem (strona główna, listy, odtwarzacz), bez zmiany
// mainMode, więc wczytana powtórka zostaje. Otwiera je górny pasek i zdanie przy wczytaniu pliku (B-13).
function PrivacyInfo({ onClose }) {
  return (
    <div className='privacy-overlay' onClick={onClose}>
      <div className='dialog' onClick={ev => ev.stopPropagation()}>
        <div className='privacy-info'>
          <h2>Privacy</h2>
          <h3>How uploads work</h3>
          <p>Every replay you load is analysed in your browser.</p>
          <p>When the replay server is online, every replay you load (up to 3 MB) is also saved on the HBRA server, so you can share it by link. When the server is offline, nothing is uploaded.</p>
          <p>Public replays are listed in “Latest replays” and “Most viewed replays”. Anyone can watch them and see nicks, chat and stats.</p>
          <p>With the box “Don't add this replay to the public list” ticked, the replay is unlisted: it is on no list and opens only from its link.</p>
          <p>We don't store your IP address. To delete a replay, send its link on Discord or by e-mail (see Contact on the home page).</p>
          {DISCORD_INVITE_URL && (
            <>
              <h3>Discord bot</h3>
              <p>The bot uses only the replay file you give it with /analyze or “Analyze replay”. It does not read the other messages on your server.</p>
              <p>The file is saved on the HBRA server like a replay loaded on this page: on the public list, or unlisted if the server admins chose so with /hbra-config. The person who sent it and the moderators can remove it with the Delete button.</p>
              <p>For limits, the Delete button and usage statistics, the bot stores: the ID and name of the server, the channel and message ID of its reply, the time, result and language of each command, and a scrambled user ID. It does not store Discord nicks or the text of messages.</p>
              <p>Like other replays on HBRA, replays from Discord also help to train the player rating models.</p>
            </>
          )}
          <h3>Analytics</h3>
          <p>The site uses Google Analytics to count visits (pages, country, device) and to see which features are used, for example that a replay was opened, a heatmap was viewed, a clip was saved or a file failed to load. Google Analytics does not get your replay files, replay links, nicks or chat.</p>
          <button type='button' onClick={onClose}>Back</button>
        </div>
      </div>
    </div>
  );
}

export default Header;
