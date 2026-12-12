// Sieć podań (B-25, kod HBRA, MIT): kto do kogo podaje, z listy podań meczu (match.passes).
//   buildPassNetwork(passes) → { Red: [{ from, to, count }], Blue: [...] }
// Liczą się tylko podania z odbiorcą (receiver) i drużyną ('Red' / 'Blue'); kolejność par = pierwsze
// wystąpienie. Działa też na podaniach z kilku meczów (np. passes dwóch połów sklejonych w UI).

export function buildPassNetwork(passes) {
  const net = { Red: [], Blue: [] }, at = new Map();
  if (!Array.isArray(passes)) return net;
  for (const p of passes) {
    if (!p || p.receiver == null || (p.team !== 'Red' && p.team !== 'Blue')) continue;
    const k = p.team + '|' + p.player + '|' + p.receiver;
    let e = at.get(k);
    if (e === undefined) {
      e = { from: p.player, to: p.receiver, count: 0 };
      at.set(k, e);
      net[p.team].push(e);
    }
    e.count++;
  }
  return net;
}
