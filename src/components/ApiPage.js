import { useState } from "react";
import { DISCORD_INVITE_URL } from "./home/ApiTile";

// B-16: podstrona API (decyzje 12 i 19). Opis zapytań, link do specyfikacji OpenAPI (public/openapi.yaml)
// i zgłoszenie po klucz API: formularz (POST /v1/key-requests na serwerze API) albo kontakt bezpośredni.
// Formularz ma pole-pułapkę (honeypot) dla botów; serwer ma też limit po IP. Kod HBRA, MIT.
//   apiUrl  adres serwera API (resolveApiBaseUrl) albo null (np. `npm start`): wtedy sam kontakt bezpośredni
//   onOpenDiscord  przejście na podstronę bota
//   onBack  powrót na stronę główną

const SPEC_URL = (import.meta.env.BASE_URL || '/') + 'openapi.yaml';
const MAX_FIELD = 500;

const ENDPOINTS = [
  { method: 'POST', path: '/v1/stats', auth: 'API key', text: 'Send a .hbr2 file (raw bytes, application/octet-stream) and get the Game Stats numbers as JSON. Add ?visibility=unlisted to keep the replay off the public lists.' },
  { method: 'GET', path: '/v1/replays/{id}/ratings', auth: 'API key', text: 'Player ratings of a saved replay (for supported futsal and big maps).' },
  { method: 'DELETE', path: '/v1/replays/{publicId}', auth: 'API key', text: 'Delete a replay that was uploaded with your key.' },
  { method: 'GET', path: '/v1/tracks', auth: 'API key', text: 'Race tracks with the best lap on each.' },
  { method: 'GET', path: '/v1/tracks/{trackHash}/records', auth: 'API key', text: 'Lap records on one track, one best lap per driver.' },
  { method: 'GET', path: '/v1/health', auth: 'none', text: 'Server status.' }
];

const EXAMPLE = `curl -X POST "https://api.haxball-replay-analyzer.com/v1/stats" \\
  -H "Authorization: Bearer hbra_live_…" \\
  -H "Content-Type: application/octet-stream" \\
  --data-binary @match.hbr2`;

function KeyRequestForm({ apiUrl }) {
  const [contact, setContact] = useState('');
  const [community, setCommunity] = useState('');
  const [purpose, setPurpose] = useState('');
  const [website, setWebsite] = useState(''); // pułapka: człowiek pola nie widzi
  const [state, setState] = useState('idle'); // idle | sending | sent | error

  async function submit(ev) {
    ev.preventDefault();
    if (state === 'sending') return;
    if (website !== '') { setState('sent'); return; }
    setState('sending');
    try {
      const res = await fetch(apiUrl + '/v1/key-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact: contact.trim().slice(0, MAX_FIELD),
          community: community.trim().slice(0, MAX_FIELD),
          purpose: purpose.trim().slice(0, MAX_FIELD),
          website: ''
        })
      });
      setState(res.ok ? 'sent' : 'error');
    } catch {
      setState('error');
    }
  }

  if (state === 'sent') {
    return <p className='v4-form-ok' role='status'>Thanks! Your request was sent. You will get the key on Discord or by e-mail.</p>;
  }

  return (
    <form className='v4-key-form' onSubmit={submit}>
      <label>
        <span>Contact (Discord nick or e-mail)</span>
        <input type='text' required maxLength={MAX_FIELD} value={contact} onChange={ev => setContact(ev.target.value)} />
      </label>
      <label>
        <span>Community or league (name and link)</span>
        <input type='text' required maxLength={MAX_FIELD} value={community} onChange={ev => setCommunity(ev.target.value)} />
      </label>
      <label>
        <span>What will you use the stats for?</span>
        <textarea rows={3} required maxLength={MAX_FIELD} value={purpose} onChange={ev => setPurpose(ev.target.value)} />
      </label>
      <label className='v4-honeypot' aria-hidden='true'>
        <span>Website</span>
        <input type='text' tabIndex={-1} autoComplete='off' value={website} onChange={ev => setWebsite(ev.target.value)} />
      </label>
      <p className='v4-muted'>We keep these details only to issue and manage your key. To have them deleted, ask on Discord or by e-mail.</p>
      <button type='submit' className='v4-btn v4-btn-primary' disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending…' : 'Request an API key'}
      </button>
      {state === 'error' && (
        <p className='v4-link-error' role='alert'>The request could not be sent. Please write to us directly (see below).</p>
      )}
    </form>
  );
}

function ApiPage({ apiUrl, onOpenDiscord, onBack }) {
  return (
    <div className='v4-mode-page v4-api-page'>
      <div className='v4-api-inner'>
        <section className='v4-panel'>
          <div className='v4-panel-head'>
            <h2 className='v4-panel-title'>Match stats API</h2>
            <button type='button' className='v4-btn v4-back' onClick={onBack}>Back</button>
          </div>
          <p>For leagues, bots and community sites: send a HaxBall replay (.hbr2) and get the numbers from Game Stats as JSON (score, goals, assists, kicks, passes, shots on goal, possession, team changes, race results). Every request needs an API key.</p>
          {DISCORD_INVITE_URL && <p>Only need match results on Discord? <a href='#discord' onClick={ev => { ev.preventDefault(); onOpenDiscord(); }}>Use the HBRA bot</a>: no key and no code.</p>}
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
          {apiUrl ? <KeyRequestForm apiUrl={apiUrl} /> : <p className='v4-muted'>The request form needs the API server, which is not connected here.</p>}
          <p className='v4-contact'>
            Or write directly: Discord falafel96 (<a href='https://haxracing.com/discord' target='_blank' rel='noreferrer'>haxracing.com/discord</a>) or turbofalafel@gmail.com. Tell us your contact, your community and what you will use the stats for.
          </p>
        </section>
      </div>
    </div>
  );
}

export default ApiPage;
