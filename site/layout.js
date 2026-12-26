// Slips fill the table to scale: area is price. A "squarified" treemap keeps them close to square.

/**
 * Lay out creators, each cut into "pay now" and "held". Tries a few arrangements and keeps the one
 * whose tightest slip has the most room for its words, so every slip can be read and tapped. While dragging, the last
 * arrangement stays unless another is clearly better, so slips do not jump about.
 * items: [{ size, first }] biggest first, first = share paid now. Returns { how, slips: [[now, held?]] }.
 */
/** 1 or more when a name and price fit: name on one line (72 x 40) or on two (54 x 60). */
export const room = q => Math.max(Math.min(q.w / 72, q.h / 40), Math.min(q.w / 54, q.h / 60));

export function arrange(items, box, last = null) {
  const n = items.length, base = items.map((_, i) => i), orders = [base];
  for (let k = 1; k < Math.min(n, 9); k++) orders.push([...base.slice(0, k), ...base.slice(k).reverse()], [...base.slice(k), ...base.slice(0, k)]);
  let best = null;
  orders.forEach((o, a) => ["side", "top"].forEach(start => {
    const how = `${n}:${a}:${start}`, r = tile(o.map(i => items[i]), box, start), slips = [];
    let thin = Infinity, long = 0;
    o.forEach((i, k) => {
      const alongW = cut(r[k], items[i].first, true), alongH = cut(r[k], items[i].first, false), least = p => Math.min(...p.map(room));
      slips[i] = least(alongW) >= least(alongH) ? alongW : alongH;
      thin = Math.min(thin, least(slips[i]));
      long += slips[i].reduce((s, q) => s + Math.max(q.w / q.h, q.h / q.w), 0);
    });
    const score = Math.min(thin, 1.3) * (how === last ? 1.12 : 1) - long / n / 60;
    if (!best || score > best.score) best = { how, slips, score };
  }));
  return best ?? { how: null, slips: [] };
}

/** items: [{ size }] in reading order. Returns rectangles that tile { x, y, w, h } exactly. */
export function tile(items, box, start = null) {
  const total = items.reduce((a, b) => a + b.size, 0), out = new Array(items.length);
  if (!total) return out;
  const scale = (box.w * box.h) / total;
  let { x, y, w, h } = box, i = 0;
  while (i < items.length) {
    const down = i === 0 && start ? start === "side" : w >= h;        // stack this row downwards, or across
    const side = down ? h : w, row = [];
    let sum = 0, worst = Infinity;
    while (i + row.length < items.length) {
      const a = items[i + row.length].size * scale, s = sum + a;
      const areas = [...row, a], bad = Math.max(...areas.map(v => Math.max((side * side * v) / (s * s), (s * s) / (side * side * v))));
      if (row.length && bad > worst) break;
      row.push(a); sum = s; worst = bad;
    }
    const thick = sum / side;
    let at = 0;
    for (const a of row) {
      const long = a / thick;
      out[i++] = down ? { x, y: y + at, w: thick, h: long } : { x: x + at, y, w: long, h: thick };
      at += long;
    }
    if (down) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
  return out;
}

/** Cut one creator's space into "pay now" and "held", side by side or one above the other. */
export function cut(r, share, across = r.w >= r.h) {
  if (share >= 1) return [r];
  return across
    ? [{ ...r, w: r.w * share }, { ...r, x: r.x + r.w * share, w: r.w * (1 - share) }]
    : [{ ...r, h: r.h * share }, { ...r, y: r.y + r.h * share, h: r.h * (1 - share) }];
}
