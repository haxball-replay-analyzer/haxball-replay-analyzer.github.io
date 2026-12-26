import Changes from './Changes.js';
import { useDispatch } from 'react-redux';
import { setMainMode, setVersion } from '../../slices/mainModeSlice.js';
import { useEffect } from 'react';
import { DISCORD_INVITE_URL } from '../home/ApiTile.js';
import { onPlainClick } from '../../urlParams.js';
import { PageClose } from '../Header.js';

function DiscordPageLink() {
  const dispatch = useDispatch();
  return <a href='#discord' onClick={onPlainClick(() => dispatch(setMainMode('discord')))}>How it works</a>;
}

const changelog = [
  {
    version: '4.0.0',
    date: '13.12.2026',
    changes: [
      'New home page with live Highlights clips (top plays, goals and racing overtakes — click to jump right to that moment in the replay)',
      'New logo: the same picture in the top bar, on the browser tab and in the installed app',
      'Every item in the top menu is now a page with its own link, and the Back button of your browser works: go back from a replay to the list, or from a page to your replay',
      'Cleaner navigation bar, and drop a .hbr2 file anywhere or paste a replay link to analyze',
      'New look of Game stats, also on phones: clickable goals, team comparison bars, sortable player table and ball-by-thirds on the real map',
      'Expected goals (xG): every shot on goal shows its chance of becoming a goal, with team and player totals',
      'Game stats: saves for players and teams, Pass network and Average positions with smarter label placement, Shot map with goals, and clearer log-scale heatmaps with a legend',
      'Game stats: tick "Always open stats after loading a file" at the bottom of the window to see the stats of your own replays right away',
      'Match card: download or copy an image with the score, goals and team stats',
      'Goal scorer updates: the last player who touched the ball (including body deflections) gets the goal; own goals are marked OG, and passes now count in Space mode too',
      'New Clip button in the player: interactive timeline range bar, one-click Match Splitter presets to pick full matches, GIF or video recording (± 5 s, any area, camera on ball or any player), and direct .hbr2 replay cutting',
      'Preview picture above the player time bar: move the mouse over the bar to see the pitch at that moment (on a computer; in races it follows the cars)',
      'Instant jumps in the player: the time bar, goals, "Watch lap" and the arrow keys go straight to the moment, also in long races (before: up to several seconds)',
      'Keyboard shortcuts in the player (Space, ←/→ for 5 s, comma/period for one frame) and deep links (?follow=<nick>&t=1:30)',
      ...(DISCORD_INVITE_URL ? [<>Discord bot: type /analyze with a .hbr2 file, or right-click a message with a replay and choose Apps → Analyze replay. The bot answers with the score, goals, player stats and ratings, and a link to the player. <DiscordPageLink /></>] : []),
      'Racing improvements: dedicated Racing tab with track lap records, driver search by nick (all tracks of a driver with place and gap to the record), track outlines, country flags, clickable "Watch lap" links, and a live race order table in the player with gaps to the leader updated every second',
      'More accurate race detection: training maps and minigames no longer show up as races, and laps that cut across the track do not count as valid',
      'Replay upload & offline upgrades: duplicate detection before upload, "Don\'t add this replay to the public list" checkbox, server status notice (replays stay local when offline), installable app (PWA), clear messages for unsupported file versions, literal % and _ search, and a new API page for leagues and bots (get your key from the Discord bot with /hbra-api create)',
      'Uploaded replays no longer lose their stats and link when the server answers slowly or when you load two files in a row',
      'The site opens faster: when you come back, Highlights and Public replays appear at once and refresh in place',
      'Simpler Settings window in the player: only Sound and Video, without the Input and Misc tabs that did nothing for replays',
      'The dates in the replay list filter use the date picker of your browser',
      'Match ratings: matches with normal pauses and substitutions are now rated too, and players need at least 30 seconds on the pitch to receive a rating'
    ]
  },
  {
    version: '3.7.1',
    date: '10.12.2026',
    changes: [
      'Replay cards now show substitutions: players who came on during the match are listed below a line with ↑ and the minute, players who went off get ↓ and the minute (for replays uploaded from now on)',
      'The ★ best rating on a replay card goes only to players who played at least half of the match'
    ]
  },
  {
    version: '3.7.0',
    date: '10.12.2026',
    changes: [
      'Added match ratings for 4v4 Futsal (EU and LatAm), with a separate model for each region',
      'Added a "Ratings" filter to the replay list',
      '"How ratings work" now explains the rating scale and when a match is rated'
    ]
  },
  {
    version: '3.6.1',
    date: '06.12.2026',
    changes: [
      'Replay cards in Latest and Most viewed lists now show match rating pills next to players for rated 3v3 Big matches'
    ]
  },
  {
    version: '3.6.0',
    date: '06.12.2026',
    changes: [
      'Added match ratings (1.0–10.0) and automatic roles (GK/DEF/MID/ATT) for 3v3 Big replays in Game Stats, with a 5-component breakdown and a "How ratings work" guide'
    ]
  },
  {
    version: '3.5.3',
    date: '06.12.2026',
    changes: [
      'Race Stats now flag suspected bot drivers ("Suspected bot") and exclude them from the fastest lap'
    ]
  },
  {
    version: '3.5.2',
    date: '06.12.2026',
    changes: [
      'Replays on maps without goals (for example award ceremonies or training maps) no longer show a race track card in the list',
      'Football replays that also have a training map or a minigame are no longer treated as races: Game Stats show the normal football stats and the list shows a normal card'
    ]
  },
  {
    version: '3.5.1',
    date: '05.12.2026',
    changes: [
      'Racing replays in the list now have their own card: a race track with the podium and times, the number of laps, the fastest lap and how many drivers took part. Replays with several races have arrows to switch between them'
    ]
  },
  {
    version: '3.5.0',
    date: '05.12.2026',
    changes: [
      'New replay list: every replay is a small pitch with both teams and the players\' flags, the score and who scored; futsal and hockey maps show an indoor court. Each card also shows the map, the game mode and how long ago the replay was added',
      'Search for several players at once: the list shows replays where all of them played. Click a nick to see that player\'s replays, or click the map name to see other replays on that map',
      'New Mode filter: Football, Futsal, Real Soccer, Hockey, SpaceBounce, Racing and Other, one or several at once',
      'Switching between Latest and Most viewed keeps your filters, and scrolling down now loads more replays in every browser'
    ]
  },
  {
    version: '3.4.2',
    date: '04.12.2026',
    changes: [
      '"Watch lap" and best lap times now start the replay 2 seconds before the driver crosses the line, so you see the lap begin',
      'Loading a file that is not a HaxBall replay now shows a clear message',
      'Searching replays by nick, team or stadium is much faster'
    ]
  },
  {
    version: '3.4.1',
    date: '04.12.2026',
    changes: [
      'Leaving a replay opened from a link now brings back the main page address, so refreshing the page no longer opens that replay again'
    ]
  },
  {
    version: '3.4.0',
    date: '04.12.2026',
    changes: [
      'New home address: haxball-replay-analyzer.com. Old links (including ?replayId= and ?thehax=) still work and redirect automatically. Player settings (Classic/Modern style, chat) are saved separately for each address, so you may need to set them once again',
      'New Racing mode: racing replays are detected automatically and open a Race Stats view, with a Match / Racing switch to go back to Match stats',
      'Race and qualifying standings, solo driver summary, lap times with deltas, the fastest lap of the session marked FL, lap time and position charts, and a track preview with the detected start/finish line and driver heatmap',
      'Click "Watch lap" or a best lap time to jump to the start of that lap and follow the driver with the camera',
      'The replay server is back: "Latest replays" and "Most viewed replays" work again with the archive from May–July 2023, and old replay links from that time open again. Every loaded replay gets a share link (details on the new Privacy page)'
    ]
  },
  {
    version: '3.3.8',
    date: '28.11.2026',
    changes: [
      'Pin the camera to any point on the field: hold Shift and click. Pick a player or the ball in Settings → Video → Player To Follow (or click on them) to follow them again. Thanks to Facundo Tuñas'
    ]
  },
  {
    version: '3.3.7',
    date: '25.11.2026',
    changes: [
      'Added support for older replay files (.hbr2 versions 1 and 2 from 2018–2019) in both the player and match statistics'
    ]
  },
  {
    version: '3.3.6',
    date: '22.11.2026',
    changes: [
      'New modern player layout matching the updated HaxBall client: translucent chat overlay on the pitch (except in Restricted mode), draggable chat height, chat opacity slider, Full/Compact background width, and hiding the chat with a button or the C key',
      'True Dynamic viewport mode: fills the screen instead of staying locked to 840x410',
      'Automatic Classic / Modern player style based on the replay date (cutoff: 24.04.2023), with a manual Auto / Modern / Classic switch in Settings → Video',
      'Fixed assists in Space Mode: they now appear next to the scorer in the goals list and are counted in the players table',
      'Fixed missing replays from thehax.pl getting stuck on the loading screen — they now show "Replay not found" and return to the main page'
    ]
  },
  {
    version: '3.3.5',
    date: '12.11.2026',
    changes: [
      'Broken or malicious replay files can no longer keep the analysis running for hours or fill the memory: replays longer than 12 hours of game time or larger than 128 MB after decompression are rejected with a message'
    ]
  },
  {
    version: '3.3.4',
    date: '11.11.2026',
    changes: [
      'Fixed stats and heatmaps on maps without two goals (e.g. race tracks): they were calculated from a game that drifted away from the real one after a few seconds'
    ]
  },
  {
    version: '3.3.3',
    date: '11.11.2026',
    changes: [
      'New "Download PNG" button next to the heatmap: saves it at the full size of the map (1 px per map unit), also on big race tracks',
      'Heatmap and thirds now keep the proportions of the map and are sharp on high-DPI screens'
    ]
  },
  {
    version: '3.3.2',
    date: '11.11.2026',
    changes: [
      'Fixed an issue where the Passes heatmap could close the whole page; a heatmap that cannot be drawn now shows a message instead',
      'Passes, assists and possession no longer carry over across a goal or into the next match',
      'A goal scored before anyone kicked the ball no longer stops the analysis; the scorer is shown as "unknown"',
      'Two players with the same nick in the room at the same time are now counted separately ("nick (2)")',
      'Click a player on the field to follow them with the camera; click the ball to follow the ball again',
      'Player To Follow lists each player only once, sorted by nick',
      'Player To Follow goes back to the ball when you open another replay',
      'With Player To Follow, the arrows to players outside the view now show their direction from the followed player, not from the ball',
      'Shots on goal now use the ball physics of the map (damping and gravity) and count shots at every opponent goal, also on maps with goals at the top and bottom',
      'Fixed the player breaking on maps whose room script hides a disc (negative radius) or moves it to an invalid position, as the HaxBall client does'
    ]
  },
  {
    version: '3.3.1',
    date: '11.11.2026',
    changes: [
      'Fixed an issue where Player To Follow could not be changed again after reopening the settings'
    ]
  },
  {
    version: '3.3.0',
    date: '08.11.2026',
    changes: [
      'Replays are now analyzed in the background, so the page stays responsive while a replay is loading',
      'The loading screen now shows the analysis progress'
    ]
  },
  {
    version: '3.2.1',
    date: '07.11.2026',
    changes: [
      'Fixed an issue where Player To Follow could track the wrong player, or the ball, instead of the selected player'
    ]
  },
  {
    version: '3.2.0',
    date: '07.11.2026',
    changes: [
      'Game stats are now calculated directly from the replay data as soon as it is loaded, which makes them more accurate',
      'The player opens paused at 1x speed, and the Play/Pause button shows its icon again',
      'Fixed "Replay error" when a replay was opened before the game resources finished downloading: the analyzer now waits for them, or shows a clear message if they fail to load'
    ]
  },
  {
    version: '3.1.5',
    date: '02.01.2025',
    changes: [
      'Added integration with Thehax Replays'
    ]
  },
  {
    version: '3.1.4',
    date: '22.07.2023',
    changes: [
      'Database is back online!'
    ]
  },
  {
    version: '3.1.3',
    date: '17.06.2023',
    changes: [
      'Added date filter - you can specify what time period you want to see replays from',
      'Visual changes and bugfixes'
    ]
  },
  {
    version: '3.1.2',
    date: '11.06.2023',
    changes: [
      'Scrolling down after reaching the bottom of replays\' list will result in loading more replays with given criteria',
      'Visual changes and bugfixes'
    ]
  },
  {
    version: '3.1.1',
    date: '13.05.2023',
    changes: [
      'Fixed major incompatibility with the newest version of Mozilla Firefox (113)',
      'In a specific case, the list of most viewed replays was showing that it was filtered by week, ' +
      'even though this filter was not enabled and counted all views - it has been fixed'
    ]
  },
  {
    version: '3.1.0',
    date: '09.05.2023',
    changes: [
      'Fixed bug that was making "Latest Replays" tab unable to open',
      'Added info about loading selected replay from database',
      'If replay doesn\'t contain any match, clicking on "Game Stats" will display the error, instead of crashing the analyzer'
    ]
  },
  {
    version: '3.0.3',
    date: '06.05.2023',
    changes: [
      'Fixed some bugs that were crashing a server'
    ]
  },
  {
    version: '3.0.2',
    date: '04.05.2023',
    changes: [
      'Fixed a bug which was causing incorrect display of replay\'s views',
      'Fixed a bug - replay wasn\'t sent when players nick contained an emoji',
      'Fixed some other bugs that were preventing replays from being sent to database'
    ]
  },
  {
    version: '3.0.1',
    date: '03.05.2023',
    changes: [
      'Fixing bugs'
    ]
  },
  {
    version: '3.0.0',
    date: '01.05.2023',
    changes: [
      'Database in Haxball Replay Analyzer! Uploaded replays are now stored in the database.',
      'Every time you upload the replay, unique link is generated - look at the address bar.',
      'Link to specific replay will automatically load the recording',
      'New tabs - "Most viewed replays" and "Latest replays"',
      'You can filter replays by file names, team names, player names, goal scorers, stadiums, space mode, real soccer mode',
      'Added button to reverse changes made by clicking "Connect 2 halves"',
      'Added Real Soccer Mode - for now it\'s only for filtering purposes, some new statistics will be added soon',
      'Modifying team names and connecting/splitting halves is possible only for author of the recording',
      'Fixed bug which made chat impossible to scroll',
      'Added some popup information',
      'Fixed some bugs and made some performance improvements',
      'I\'m going to make a new "Community" tab with links and some short descriptions. If you want to advertise your haxball community, ' +
      'feel free to contact with me on discord or by e-mail. In the future, replays will be filtered also by communities.'
    ]
  },
  {
    version: '2.1.0',
    date: '21.03.2023',
    changes: [
      'Heatmaps are generated with background of actual match stadium, instead of the default one',
      'Added possibility to connect 2 halves of the match - if replay has 2 matches in it, the Connect 2 Halves button appears next to list of matches',
      'Added possibility to check almost every player statistic\'s heatmap - click on choosen player Goals, Assists, Kicks, Passes, Shots on Goal to see where they occured',
      'Changed the way analyzer behaves after user clicked a goal on game stats - now it rewind the recording to 5 seconds before the goal',
      'Added some tooltips to replay and game stats buttons',
      'Some visual improvements',
      'Added link to "Help" in a header',
      'Fixed incorrect display of "Couldn\'t load the file" error',
      'Fixed bug occuring when two separate replays are loaded one after one'
    ]
  },
  {
    version: '2.0.2',
    date: '15.03.2023',
    changes: [
      'Minor changes and bugfixes'
    ]
  },
  {
    version: '2.0.1',
    date: '17.02.2023',
    changes: [
      'Small bugfixes'
    ]
  },
  {
    version: '2.0.0',
    date: '16.02.2023',
    changes: [
      'Whole code has been restructured and moved to React.js',
      'Bug fixed - user was unable to download map if match was played in Space Mode',
      'Clicking outside the Match Stats will close them',
      'Team names will shrink with the length of user input',
      'Slightly changed appearance and added animations'
    ]
  },
  {
    version: '1.17',
    date: '24.01.2023',
    changes: [
      'Change the camera focus to a specific player - click [Settings] > [Video] > [Player To Follow]',
      'Download map extracted from recording - button will appear on top of Game Stats tab only if author of the stadium didn\'t set the "canBeStored" property to false',
      'Fixed Settings button bug and display of icons'
    ]
  },
  {
    version: '1.16',
    date: '07.01.2023',
    changes: [
      'Small fixes'
    ]
  },
  {
    version: '1.15',
    date: '30.12.2022',
    changes: [
      'Some visual changes' // tu coś innego weź wymyśl
    ]
  },
  {
    version: '1.14',
    date: '12.10.2020',
    changes: [
      'The positions of the buttons "Previous match" and "Next match" have been changed, so they stay in the same place while scrolling through matches'
    ]
  },
  {
    version: '1.13',
    date: '10.10.2020',
    changes: [
      'From now on, matches in which no one touched the ball will not be included in the statistics',
      'Analyzer is adapted to any changes to the source code (at least I think it is). If you find any bug, please report it to me',
      'Added drop-down list for selecting the displayed match (next to the "Match Stats")'
    ]
  },
  {
    version: '1.12',
    date: '13.07.2020',
    changes: [
      'Improved performance'
    ]
  },
  {
    version: '1.11',
    date: '12.07.2020',
    changes: [
      'Fixed some bugs'
    ]
  },
  {
    version: '1.10',
    date: '1.07.2020',
    changes: [
      'Fixed some bugs caused by changing haxball source code'
    ]
  },
  {
    version: '1.09',
    date: '6.06.2020',
    changes: [
      'Fixed bug("double-counting" shots on goal when user plays the rec)',
      'Added "Space Mode" - bump counter, ball touches counter.Goalscorer is the last player to touch the ball(not the last kicker), same as assist.Space Mode is loaded if match was played  on map with spacebounce physics',
      'Fixed heatmaps(they didn\'t display correctly for players with non-standard flags)'
    ]
  },
  {
    version: '1.08',
    date: '3.06.2020',
    changes: [
      'Fixed bug appearing when long replays are loaded'
    ]
  },
  {
    version: '1.07',
    date: '1.06.2020',
    changes: [
      'Heatmaps for all players(move your mouse over nick)',
      'Slightly changed design, hope it\'s clearer now',
      'Fixed some bugs(Percentages in each thirds are now counted correctly)'
    ]
  },
  {
    version: '1.06',
    date: '24.05.2020',
    changes: [
      'Clicking on a goal at "Game stats" tab switches to replay(right before that goal)',
      'Added info about percentage of time the ball was in each third'
    ]
  },
  {
    version: '1.05',
    date: '22.05.2020',
    changes: [
      'Added info about match duration',
      'Fixed some bugs'
    ]
  },
  {
    version: '1.04',
    date: '19.05.2020',
    changes: [
      'Stats in PLAYERS table are now sortable, click on the header',
      'Fixed a bug occuring when game isn\'t manually stopped',
      'Each player\'s row has a color of team, Spectators aren\'t included in stats',
      'Fixed a bug that caused incorrect counting of red shots on goal'
    ]
  },
  {
    version: '1.03',
    date: '17.05.2020',
    changes: [
      'Team names(RED / BLUE) are now editable, just click on them',
      'Fixed sounds and pop - up messages'
    ]
  },
  {
    version: '1.02',
    date: '15.05.2020',
    changes: [
      'Fixed bug with doubling stats when user rewatch the match',
      'Added Passes and Shots on Goal to statistics'
    ]
  },
  {
    version: '1.01',
    date: '12.05.2020',
    changes: [
      'Fixed some bugs'
    ]
  },
  {
    version: '1.00',
    date: '08.05.2020',
    changes: [
      'Created the analyzer.Load replay and click "Game stats"'
    ]
  }
];

// Strona główna (makieta A2): `versions` najnowszych wersji, w każdej najwyżej `items` zmian; bez własnego suwaka.
function Changelog({ versions = changelog.length, items = Infinity }) {

  const dispatch = useDispatch();

  useEffect(() => {
    dispatch(setVersion(changelog[0].version))
  }, [dispatch])

  return (
    <div id="changelist">
      {changelog.slice(0, versions).map(change => <Changes key={change.version} change={change} items={items} />)}
    </div >
  );
}

// Podstrona `#changelog` („Full changelog” na stronie głównej): wszystkie wersje na szerokość strony.
export function ChangelogPage() {
  return (
    <div className='v4-mode-page v4-api-page'>
      <div className='v4-api-inner v4-cl-inner'>
        <section className='v4-panel'>
          <div className='v4-panel-head'>
            <h2 className='v4-panel-title'>Changelog</h2>
            <PageClose />
          </div>
          <ol className='v4-cl-list'>
            {changelog.map(change => (
              <li key={change.version} className='v4-cl-version'>
                <h3>v{change.version} <span>{change.date}</span></h3>
                <ul>
                  {change.changes.map((text, i) => <li key={i}>{text}</li>)}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

export default Changelog;
