import { useDispatch } from "react-redux";
import { setMainMode } from "../../slices/mainModeSlice";
import { onPlainClick } from "../../urlParams";
import { DISCORD_INVITE_URL } from "./ApiTile";
import { PageClose } from "../Header";

// B-13, TD-007 (decyzje 4 i 25): co dzieje się z wczytanym plikiem, jedno zdanie i link do „Privacy”.
//   uploads   strona wyśle plik na serwer (serwer ustawiony i połączenie nie jest zamknięte)
//   unlisted  pole „Don't add this replay to the public list” (decyzja 25: plik idzie na serwer poza listy)
// Bez serwera pole znika, a zdanie mówi, że plik zostaje w przeglądarce (nic nie jest wysyłane); ramka ma tę samą wysokość.
function PrivacyNote({ uploads, unlisted, onUnlistedChange }) {
  const dispatch = useDispatch();

  const privacyLink = <a href='#privacy' onClick={onPlainClick(() => dispatch(setMainMode('privacy')))}>Privacy</a>;

  if (!uploads) {
    return (
      <div className='v4-privacy'>
        <p className='v4-privacy-note'>
          The replay server is offline, so your replay stays in this browser and is not uploaded. {privacyLink}
        </p>
      </div>
    );
  }

  return (
    <div className='v4-privacy'>
      <label className='v4-unlisted'>
        <input type='checkbox' checked={unlisted} onChange={ev => onUnlistedChange(ev.target.checked)} />
        <span>Don't add this replay to the public list</span>
      </label>
      <p className='v4-privacy-note'>
        Replays are saved on our server; unlisted ones open only by link. {privacyLink}
      </p>
    </div>
  );
}

// Decyzja 4: strona „Privacy” (`#privacy`), z menu i ze zdania przy wczytaniu pliku (B-13). Wczytana powtórka zostaje.
export function PrivacyPage() {
  return (
    <div className='v4-mode-page v4-api-page'>
      <div className='v4-api-inner'>
        <section className='v4-panel v4-text-page'>
          <div className='v4-panel-head'>
            <h2 className='v4-panel-title'>Privacy</h2>
            <PageClose />
          </div>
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
              <p>When an admin gets an API key with /hbra-api, HBRA also stores the server name and the Discord user ID of that person, to contact them about the key, and the time and result of each API request.</p>
              <p>Like other replays on HBRA, replays from Discord also help to train the player rating models.</p>
            </>
          )}
          <h3>External replays (thehax.pl)</h3>
          <p>HBRA lists public replays from replay.thehax.pl with its owner's permission. We store match stats, nicks and ratings, without hosting the .hbr2 files.</p>
          <p>When you watch a thehax.pl replay from our lists, your browser downloads the file directly from replay.thehax.pl.</p>
          <p>To remove a listing from HBRA, contact us on Discord or by e-mail; removing the replay file itself is handled on replay.thehax.pl.</p>
          <h3>Analytics</h3>
          <p>The site uses Google Analytics to count visits (pages, country, device) and to see which features are used, for example that a replay was opened, a heatmap was viewed, a clip was saved or a file failed to load. Google Analytics does not get your replay files, replay links, nicks or chat.</p>
        </section>
      </div>
    </div>
  );
}

export default PrivacyNote;
