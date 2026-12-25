import { useDispatch } from "react-redux";
import { setMainMode } from "../slices/mainModeSlice";
import { onPlainClick } from "../urlParams";
import { PageClose } from "./Header";
import { DISCORD_INVITE_URL } from "./home/ApiTile";

// B-55: podstrona `#discord` o bocie: przykład odpowiedzi, sposoby użycia, ustawienia, uprawnienia i dopiero tu
// przycisk dodania do serwera. Kod HBRA, MIT.
// Obraz karty (public/discord-card.png) rysuje kod bota ze zmyślonych danych; wiadomość wokół niego to HTML bez działających przycisków.

const BASE = import.meta.env.BASE_URL || '/';
const CARD_ALT = 'Match card: Red 3 : 2 Blue, with goal scorers and times, possession, shots, passes and kicks of both teams, and a table of players with ratings.';

// Te same nazwy co w `/hbra-config` i w oknie uprawnień Discorda (hbra-server, bot/commands.js i bot/client.js).
const SETTINGS = [
  ['Visibility', 'save replays from your server on the public HBRA list (default) or as unlisted, only for people with the link'],
  ['Players', 'show or hide the player table'],
  ['Possession', 'show or hide possession, shots, passes and kicks'],
  ['Ratings', 'show or hide player ratings (on supported maps)']
];
const PERMISSIONS = [
  ['View Channels, Send Messages', 'to answer in the channel where you use it'],
  ['Attach Files, Embed Links', 'to send the match card and the link to the replay']
];

function Rows({ items }) {
  return (
    <dl className='v4-dc-rows'>
      {items.map(([name, text]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExampleReply() {
  return (
    <figure className='v4-panel v4-dc-example'>
      <div className='v4-dc-msg'>
        <img className='v4-dc-avatar' src={BASE + 'icon-192.png'} width='40' height='40' alt='' />
        <div className='v4-dc-body'>
          <div className='v4-dc-used'>↪ Nova used <b>/analyze</b></div>
          <div className='v4-dc-author'>Haxball Replay Analyzer <span>APP</span></div>
          <div className='v4-dc-container'>
            <img src={BASE + 'discord-card.png'} width='1100' height='772' alt={CARD_ALT} />
            <p>Saved on the public HBRA list. The uploader or a moderator can delete it.</p>
            <div className='v4-dc-buttons' aria-hidden='true'>
              <span>Open replay ↗</span>
              <span>Stats as text</span>
              <span className='is-danger'>Delete</span>
            </div>
          </div>
        </div>
      </div>
      <figcaption>
        <p className='v4-muted'>Example reply. The players and numbers are made up.</p>
        <p>If the replay has more than one match, pick the match under the card. Races get their own card with positions, gaps and best laps.</p>
      </figcaption>
    </figure>
  );
}

function DiscordPage() {
  const dispatch = useDispatch();

  return (
    <div className='v4-mode-page v4-api-page'>
      <div className='v4-api-inner'>
        <div className='v4-dc-grid'>
          <section className='v4-panel v4-dc-intro'>
            <div className='v4-panel-head'>
              <h2 className='v4-panel-title'>Discord bot</h2>
              <PageClose />
            </div>
            <p>Give the bot a HaxBall replay (.hbr2) and it answers in the channel with a match card: score, goals, team stats, players and their ratings, plus a link to watch the replay.</p>
            {DISCORD_INVITE_URL && (
              <a className='v4-btn v4-btn-primary v4-dc-add' href={DISCORD_INVITE_URL} target='_blank' rel='noreferrer'>Add to server</a>
            )}
            <p className='v4-muted'>Free. You need the Manage Server permission to add it. Not an admin? Send them the link to this page.</p>
          </section>
          <ExampleReply />
          <section className='v4-panel v4-dc-how'>
            <h2 className='v4-panel-title'>How to use it</h2>
            <h3>Send a replay</h3>
            <p className='v4-dc-demo'><b>/analyze</b> <span>replay: match.hbr2</span></p>
            <p className='v4-muted'>Type /analyze, pick the .hbr2 file and send.</p>
            <h3>Or use a replay already in the chat</h3>
            <p className='v4-dc-demo'><span>right-click the message</span> → <span>Apps</span> → <b>Analyze replay</b></p>
            <p className='v4-muted'>On a phone, press and hold the message instead.</p>
          </section>
          <section className='v4-panel v4-dc-settings'>
            <h2 className='v4-panel-title'>Settings for admins</h2>
            <p>Anyone with the Manage Server permission can change these with <code>/hbra-config</code>:</p>
            <Rows items={SETTINGS} />
            <p>Building your own bot or league site? Get an API key for your server with <code>/hbra-api create</code>. <a href='#api' onClick={onPlainClick(() => dispatch(setMainMode('api')))}>Match stats API</a></p>
          </section>
          <section className='v4-panel v4-dc-privacy'>
            <h2 className='v4-panel-title'>Permissions and privacy</h2>
            <Rows items={PERMISSIONS} />
            <p>The bot uses only the replay you give it and does not read the other messages on your server. Files up to 10 MB work; those up to 3 MB are also saved on HBRA and get a link to the player. The person who sent a replay and the moderators can delete it. <a href='#privacy' onClick={onPlainClick(() => dispatch(setMainMode('privacy')))}>Privacy</a></p>
          </section>
        </div>
      </div>
    </div>
  );
}

export default DiscordPage;
