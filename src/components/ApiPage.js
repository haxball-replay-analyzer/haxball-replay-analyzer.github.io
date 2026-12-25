import { onPlainClick } from "../urlParams";
import { PageClose } from "./Header";
import { DISCORD_INVITE_URL } from "./home/ApiTile";

// B-16, B-68: podstrona API. Opis zapytań, link do specyfikacji OpenAPI (public/openapi.yaml) i jak dostać klucz:
// komenda bota Discord (decyzja 68) albo kontakt bezpośredni. Kod HBRA, MIT.
//   onOpenDiscord  przejście na podstronę bota

const SPEC_URL = (import.meta.env.BASE_URL || '/') + 'openapi.yaml';

const ENDPOINTS = [
  { method: 'POST', path: '/v1/stats', auth: 'API key', text: 'Send a .hbr2 file (raw bytes, application/octet-stream) and get the Game Stats numbers as JSON. Add ?visibility=unlisted to keep the replay off the public lists.' },
  { method: 'GET', path: '/v1/replays/{id}/ratings', auth: 'API key', text: 'Player ratings of a saved replay (for supported futsal and big maps).' },
  { method: 'DELETE', path: '/v1/replays/{publicId}', auth: 'API key', text: 'Delete a replay that was uploaded with your key.' },
  { method: 'GET', path: '/v1/health', auth: 'none', text: 'Server status.' }
];

const EXAMPLE = `curl -X POST "https://api.haxball-replay-analyzer.com/v1/stats" \\
  -H "Authorization: Bearer hbra_live_…" \\
  -H "Content-Type: application/octet-stream" \\
  --data-binary @match.hbr2`;

function ApiPage({ onOpenDiscord }) {
  return (
    <div className='v4-mode-page v4-api-page'>
      <div className='v4-api-inner'>
        <section className='v4-panel'>
          <div className='v4-panel-head'>
            <h2 className='v4-panel-title'>Match stats API</h2>
            <PageClose />
          </div>
          <p>For leagues, bots and community sites: send a HaxBall replay (.hbr2) and get the numbers from Game Stats as JSON (score, goals, assists, kicks, passes, shots on goal, possession, team changes, race results). Every request needs an API key.</p>
          {DISCORD_INVITE_URL && <p>Only need match results on Discord? <a href='#discord' onClick={onPlainClick(onOpenDiscord)}>Use the HBRA bot</a>: no key and no code.</p>}
          <ul className='v4-endpoints'>
            {ENDPOINTS.map(e => (
              <li key={e.method + e.path}>
                <code><span className={'v4-method v4-method-' + e.method.toLowerCase()}>{e.method}</span> {e.path}</code>
                <span className='v4-muted'>{e.text}{e.auth === 'none' ? ' No key needed.' : ''}</span>
              </li>
            ))}
          </ul>
          <pre className='v4-code'>{EXAMPLE}</pre>
          <p><a href={SPEC_URL} target='_blank' rel='noreferrer'>OpenAPI specification (openapi.yaml)</a></p>
          <p className='v4-muted'>Keep your key on your server or bot. Never put it in a web page: every visitor could read it. Replays sent to the API are saved like replays loaded on this page (public by default, unlisted with ?visibility=unlisted; files up to 3 MB).</p>
        </section>
        <section className='v4-panel'>
          <h2 className='v4-panel-title'>Get an API key</h2>
          {DISCORD_INVITE_URL && (
            <>
              <ol className='v4-steps'>
                <li><a href='#discord' onClick={onPlainClick(onOpenDiscord)}>Add the HBRA bot</a> to your Discord server.</li>
                <li>Type <code>/hbra-api create</code> on that server. You need the Manage Server permission.</li>
                <li>Copy the key from the reply. Only you can see it, and it is shown once.</li>
              </ol>
              <p>Free: 60 replays an hour and 500 a day for each Discord server. <code>/hbra-api status</code> shows your usage, <code>rotate</code> replaces a lost key and <code>revoke</code> turns it off. The key works as long as the bot is on your server.</p>
            </>
          )}
          <p className='v4-contact'>
            No Discord server, or need higher limits? Write to us: Discord falafel96 (<a href='https://haxracing.com/discord' target='_blank' rel='noreferrer'>haxracing.com/discord</a>) or turbofalafel@gmail.com.
          </p>
        </section>
      </div>
    </div>
  );
}

export default ApiPage;
