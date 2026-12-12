// B-14, B-16 (decyzja 19): kafelek API u góry strony głównej, jeden przycisk do podstrony API.
function ApiTile({ onOpen }) {
  return (
    <section className='v4-panel v4-api-tile' aria-labelledby='v4-api-title'>
      <p className='v4-eyebrow'>For leagues, bots and community sites</p>
      <h2 id='v4-api-title'>Match stats API</h2>
      <p className='v4-muted'>Send a .hbr2 file and get the Game Stats numbers as JSON. Access is by API key: you can request one on the API page.</p>
      <button type='button' className='v4-btn v4-btn-primary v4-api-go' onClick={onOpen}>Go to the API page →</button>
    </section>
  );
}

export default ApiTile;
