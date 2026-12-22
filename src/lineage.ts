import type { Data } from "./record";

// A recorded genealogy can include legal/adoptive kin, skipped generations,
// and disputed routes. Never turn across a sibling or marriage edge.
export function isolateLineage(db: Pick<Data,"people"|"links">, root: number) {
  const kinds = new Set(["parent","ancestor","lineage","grandparent","adoption","household"]);
  const up: number[][] = db.people.map(()=>[]);
  const down: number[][] = db.people.map(()=>[]);
  db.links.forEach((l,i)=>{
    if (!kinds.has(l.kind)) return;
    up[l.b].push(i); down[l.a].push(i);
  });
  const edges = new Set<number>();
  function walk(adj: number[][], direction: "a" | "b") {
    const seen = new Set([root]), queue = [root];
    for (let i=0;i<queue.length;i++) for (const e of adj[queue[i]]) {
      edges.add(e);
      const id = db.links[e][direction];
      if (!seen.has(id)) { seen.add(id); queue.push(id); }
    }
    seen.delete(root);
    return seen;
  }
  const ancestors = walk(up,"a"), descendants = walk(down,"b");
  return { root, ancestors, descendants, ids:new Set([root,...ancestors,...descendants]), edges };
}
export type Lineage = ReturnType<typeof isolateLineage>;
