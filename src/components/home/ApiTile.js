// Prawa kolumna u góry strony głównej: bot Discord (B-55, decyzja 60) i API (B-14, B-16, decyzja 19).

// Application ID z portalu Discorda (jawne). Pusty tekst chowa na stronie linki do bota i przycisk dodania.
const DISCORD_APP_ID = '1582478626002043102';

// Przycisk z tym adresem jest tylko na podstronie bota (DiscordPage.js); reszta strony prowadzi do `#discord`.
// Te same uprawnienia co w bocie (hbra-server, bot/client.js): View Channels, Send Messages, Embed Links, Attach Files.
export const DISCORD_INVITE_URL = DISCORD_APP_ID &&
  `https://discord.com/oauth2/authorize?client_id=${DISCORD_APP_ID}&scope=bot+applications.commands&permissions=52224&integration_type=0`;

function ApiTile({ onOpen, onOpenDiscord }) {
  return (
    <div className='v4-tiles'>
      {DISCORD_INVITE_URL && (
        <section className='v4-panel v4-tile' aria-labelledby='v4-discord-title'>
          <h2 id='v4-discord-title'>Discord bot</h2>
          <p className='v4-muted'>Type /analyze with a .hbr2 file: score, goals, player stats and ratings right in the channel.</p>
          <button type='button' className='v4-btn v4-btn-primary' onClick={onOpenDiscord}>See how it works →</button>
        </section>
      )}
      <section className='v4-panel v4-tile' aria-labelledby='v4-api-title'>
        <h2 id='v4-api-title'>Match stats API</h2>
        <p className='v4-muted'>Send a .hbr2 file and get its Game Stats as JSON. For leagues, bots and community sites.</p>
        <button type='button' className='v4-btn v4-btn-primary' onClick={onOpen}>API page →</button>
      </section>
    </div>
  );
}

export default ApiTile;
