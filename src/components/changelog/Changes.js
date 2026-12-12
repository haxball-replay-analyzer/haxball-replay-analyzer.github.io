import Change from "./Change";

function Changes(props) {

  function changeList(z) {
    const a = z.change.changes;
    const limit = z.items == null ? a.length : z.items;
    const b = a.slice(0, limit).map((change, i) => <Change key={i} change={change} />)
    const more = a.length - b.length;
    return (
      <ul>
        {b}
        {more > 0 && <li className='changelog-more'>…and {more} more</li>}
      </ul>
    )
  }

  return (
    <div>
      <h4>v{props.change.version} - {props.change.date}</h4>
      {changeList(props)}
    </div>
  );
}

export default Changes;