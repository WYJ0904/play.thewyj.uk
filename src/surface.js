"use strict";
const G = require("./engine");
const { tile, card } = require("./view");
const { identity } = require("./online/table-ui");
const rad = Math.PI / 180;
function axis(i, u, v) {
  // u increases towards the seat's own right. v increases towards the rail.
  return [
    [u, v],
    [v, -u],
    [-u, -v],
    [-v, u],
  ][i];
}
const backTile = '<span class="tile hidden-tile"></span>';
function wallSlots(wall, kan) {
  // Slot 0 is the first tile dealt. After each kan the last live tile
  // becomes part of the dead wall; a replacement comes from the other end.
  const start = 122 - wall - kan;
  const slots = [];
  for (let k = start; k < 136; k++) {
    if ([134, 135, 132, 133].slice(0, kan).includes(k)) continue;
    const index = (k + 8) % 136;
    const side = (4 - Math.floor(index / 34)) % 4;
    const dead = k >= 122 - kan;
    const d = 134 - k;
    slots.push({
      k,
      side,
      stack: 16 - Math.floor((index % 34) / 2),
      top: k % 2 === 0,
      dead,
      indicator: d >= 4 && d <= 4 + kan * 2 && !(d % 2) ? (d - 4) / 2 : -1,
    });
  }
  return slots;
}
function exposed(m, i) {
  // In the engine the first tile is the one claimed from another river.
  if (!m.open)
    return m.tiles.map((t, j) => ({ t, hidden: j === 0 || j === 3 }));
  const rel = (m.from - i + 4) % 4;
  const index = rel === 3 ? 0 : rel === 2 ? 1 : m.kan && !m.added ? 3 : 2;
  const others = m.tiles.slice(1).sort((a, b) => a.t - b.t);
  if (m.added) others.splice(others.indexOf(m.tiles[3]), 1);
  others.splice(index, 0, m.tiles[0]);
  return others.map((t, j) => ({
    t,
    side: j === index,
    extra: j === index && m.added ? m.tiles[3] : null,
  }));
}
function layout(id, g, sel, width, height, previous) {
  const parts = new Map(),
    anchors = [];
  const add = (key, kind, seat, x, y, w, h, a, z, html, extra = {}) => {
    const p = { key, kind, seat, x, y, w, h, a, z, html, ...extra };
    parts.set(key, p);
    return p;
  };
  const surface = {
    id,
    parts,
    view: g.view,
    called: new Map(),
    anchors,
    width,
    height,
    turn: g.turn,
    phase: g.phase,
    round: g.round,
    done: g.done,
    totals: g.players.map((p) => p.total || 0),
    gains: g.done && id === "poker" ? g.gains : null,
    log: g.log[0],
    dealer: g.dealer,
    n: g.players.length,
    kan: g.kanCount,
    wall: g.wall?.length,
    latest: g.latest,
    riichi: g.players.map((p) => !!p.riichi),
  };
  // One camera aspect per physical table. Portrait controls can spill onto
  // the surrounding mat without changing the projection of the rail.
  const aspect = { mah: 1, poker: 2.12, dd: 2.04 }[id];
  // A single world unit for both axes. Reflow the scoreboards above and
  // below a square on narrow screens instead of stretching the playing field.
  const floatingHeader = height < 490 && width / height > 1.92;
  const flanks = width - height * 0.97 >= (floatingHeader ? 334 : 264);
  const W =
    id === "mah"
      ? Math.min(width * 0.978, height * (flanks ? 0.97 : 0.69))
      : Math.min(width * 0.99, height * aspect * 0.97);
  const planeH = W / aspect;
  const tall = height > width * 1.05,
    compact = height < 390;
  const H =
    id === "mah"
      ? planeH
      : Math.min(height, Math.max(planeH, width < 630 ? width * 1.46 : planeH));
  const cx = width / 2,
    cy = height / 2;
  surface.aspect = aspect;
  const point = (x, y) => [cx + x * W, cy + y * H];
  const label = (key, i, x, y, html, cl = "") =>
    add(key, "tag", i, x, y, 0, 0, 0, 55, html, { cl });
  surface.W = W;
  surface.H = H;
  if (id === "mah") {
    // Offset all four sectors together, leaving room for a full-size rack
    // in the foreground. Only the near rack projects beyond the two rails.
    const mid = cy - H * 0.036;
    const dial = H * 0.181;
    const dora = g.indicators();
    const round =
      G.tileName(g.wind) + ["一", "二", "三", "四"][g.round % 4] + "局";
    const display =
      `<div class="wind-center"><b>${round}</b><span>余 <em>${g.wall.length}</em></span></div>` +
      g.players
        .map(
          (p, i) =>
            `<span class="wind wind${i} ${i === g.turn ? "active" : ""}">${G.tileName(g.seat(i))}</span>`,
        )
        .join("");
    add("dial", "dial", -1, cx, mid, dial, dial, 0, 2, display);
    const gutter = (width - W) / 2;
    const panelW = flanks
      ? Math.min(236, gutter - (floatingHeader ? 79 : 24))
      : W;
    const panelH = flanks ? H * 0.43 : H * 0.18;
    const panelX = flanks ? (W + panelW) / 2 + Math.min(gutter * 0.08, 22) : 0;
    const panelY = flanks ? mid : cy - H * 0.62;
    const style = flanks ? "side" : "strip";
    const scores = g.players
      .map(
        (p, i) =>
          `<div class="${g.turn === i ? "current" : ""}"><b>${G.tileName(g.seat(i))}</b><span>${identity(p)}</span><strong>${g.scores[i]}</strong></div>`,
      )
      .join("");
    add(
      "mah-scores",
      "mah-scores",
      -1,
      cx + panelX,
      panelY,
      panelW,
      panelH,
      0,
      3,
      scores,
      { cl: style },
    );
    add(
      "mah-indicators",
      "mah-indicators",
      -1,
      cx - panelX,
      flanks ? mid : cy + H * 0.62,
      panelW,
      panelH,
      0,
      3,
      `<div class="mah-dora"><span>宝牌指示</span><div>${dora.map(tile).join("")}</div></div>` +
        `<div class="mah-counter"><span>本场</span><strong>${g.honba}</strong><span>供托</span><strong>${g.sticks}</strong></div>`,
      { cl: style },
    );
    const slots = wallSlots(g.wall.length, g.kanCount);
    const wallAt = (side, stack, top, dead) => {
      const w = H * 0.0338;
      const [dx, dy] = axis(
        side,
        (stack - 8) * w * 1.023,
        H * (dead ? 0.332 : 0.325),
      );
      return {
        x: cx + dx - (top && side % 2 ? Math.sign(dx) * w * 0.238 : 0),
        y: mid + dy - (top ? w * (side % 2 ? 0.06 : 0.253) : 0),
        w,
        a: -90 * side,
      };
    };
    surface.wallAt = wallAt;
    for (const slot of slots) {
      const { k, side, stack, top, dead, indicator } = slot;
      const { x, y, w, a } = wallAt(side, stack, top, dead);
      add(
        "w" + k,
        "wall",
        side,
        x,
        y,
        w,
        w * 1.36,
        a,
        top ? 6 : 4,
        indicator >= 0 ? tile(dora[indicator]) : backTile,
        {
          dead,
          top,
          cl: (dead ? "dead " : "") + (indicator >= 0 ? "dora" : ""),
          indicator,
        },
      );
    }
    for (let i = 0; i < 4; i++) {
      const p = g.players[i];
      const local = (u, v) => {
        const [dx, dy] = axis(i, u, v);
        return [cx + dx, mid + dy];
      };
      const rail = H * (i % 2 ? 0.434 : i ? 0.409 : 0.451);
      const size = H * 0.041;
      const limit = i ? H * 0.35 : Math.min(width * 0.482, H * 0.808);
      anchors[i] = { x: local(0, rail)[0], y: local(0, rail)[1], a: -90 * i };
      const tail = Math.max(6, p.river.filter((r) => !r.called).length - 12);
      let count = 0,
        shift = 0,
        sideNext = false;
      for (const t of p.river) {
        const claimed = t.called && parts.get("m" + t.id);
        const sideways = t.riichi || sideNext;
        if (!t.called) sideNext = false;
        const row = Math.min(2, Math.floor(count / 6)),
          col = count - row * 6;
        if (!col) shift = 0;
        // Four interlocking sectors. Offset the left edge so a sideways
        // declaration still clears the next player's first discard.
        const step =
          row === 2
            ? Math.min(size, (H * 0.37) / (Math.max(tail, col + 1) + 0.36))
            : size;
        const u =
          -0.168 * H +
          (col + 0.5 + shift + (sideways ? 0.18 : 0)) * step * 1.039;
        const v = H * (0.14 + row * 0.061);
        const [x, y] = local(u, v);
        add(
          "m" + t.id,
          "river",
          i,
          x,
          y,
          step,
          step * 1.36,
          -90 * i + (sideways ? 90 : 0),
          12 + row,
          tile(t),
          { cl: t.id === g.latest ? "recent" : "", sideways },
        );
        if (t.called) {
          const k = "m" + t.id;
          surface.called.set(k, parts.get(k));
          if (claimed) parts.set(k, claimed);
          else parts.delete(k);
          if (t.riichi) sideNext = true;
          continue;
        }
        if (sideways) shift += 0.36;
        count++;
      }
      const revealed = g.done && g.result?.winners?.some((w) => w.i === i);
      // A pending added kan is a declaration, not a completed meld. The
      // offer (or a chankan result) has already made exactly one tile public.
      // Never use the identity of an unannounced opponent tile to find it.
      const pending = g.upgrade && (g.done ? g.result : g.offer);
      const fourth = pending?.from === i ? pending.t : null;
      const hand = [...p.hand];
      if (!i || revealed)
        hand.sort(
          (a, b) => (a.id === p.drawn) - (b.id === p.drawn) || a.t - b.t,
        );
      const meldWidth = Math.min(H * (i ? 0.0334 : 0.052), limit / 10.1);
      let cursor = limit;
      for (const [j, m] of p.melds.entries()) {
        const prior = previous?.parts.get("m" + m.tiles[0].id);
        const added =
          m.open &&
          m.kan &&
          (m.added ||
            g.log.includes(p.name + " 加杠 " + G.tileName(m.t)) ||
            prior?.added ||
            (prior?.kan === false && prior.kind === "meld") ||
            (m.tiles[3] &&
              m.tiles[3].t === m.t &&
              previous?.added?.includes(m.tiles[0].id)));
        if (added) (surface.added ??= []).push(m.tiles[0].id);
        const entries = exposed({ ...m, added }, i).reverse();
        for (const e of entries) {
          const w = meldWidth,
            span = w * (e.side ? 1.36 : 1),
            u = cursor - span / 2;
          const place = (t, offset) =>
            add(
              "m" + t.id,
              "meld",
              i,
              ...local(u, rail + (i === 2 ? H * 0.012 : 0) - offset),
              w,
              w * 1.36,
              -90 * i + (e.side ? 90 : 0),
              27 + j,
              e.hidden ? backTile : tile(t),
              {
                added,
                kan: m.kan,
                call: m.kan
                  ? added
                    ? "加杠"
                    : m.open
                      ? "明杠"
                      : "暗杠"
                  : m.kind === "seq"
                    ? "吃"
                    : "碰",
                hidden: e.hidden,
                from: m.from,
                sideways: !!e.side,
              },
            );
          place(e.t, 0);
          if (e.extra) place(e.extra, w * 1.04);
          cursor -= span + w * 0.035;
        }
        cursor -= meldWidth * 0.36;
      }
      // Reserve the draw slot throughout the turn so tsumogiri does not
      // recenter the other thirteen tiles or change their hit boxes.
      if (p.melds.length) cursor -= meldWidth * 0.53;
      const capacity = 14 - p.melds.length * 3;
      const span = (capacity - 1) * 1.046 + 1.36;
      const w = Math.min(H * (i ? 0.045 : 0.102), (cursor + limit) / span);
      const start = Math.min(-(span - 1) * w * 0.5, cursor - (span - 0.5) * w);
      hand.forEach((t, j) => {
        const drawn = t.id === p.drawn,
          selected = !i && sel.includes(t.id);
        const declared =
          fourth && (i ? j === hand.length - 1 : fourth.id === t.id);
        const concealed = !!i && !revealed && !declared;
        const u = start + j * w * 1.046 + (drawn ? w * 0.36 : 0);
        const [x, y] = declared
          ? local(H * 0.257, H * 0.254)
          : local(u, rail - (selected ? w * 0.14 : 0));
        const shownWidth = declared ? size : w;
        add(
          concealed
            ? "back-" + i + "-" + j
            : "m" + (declared ? fourth.id : t.id),
          "hand",
          i,
          x,
          y,
          shownWidth,
          shownWidth * 1.36,
          -90 * i,
          30 + (i === 3 ? hand.length - 1 - j : j),
          concealed ? backTile : tile(declared ? fourth : t),
          {
            hidden: concealed,
            declared: !!declared,
            drawn,
            choice: !i ? t.id : null,
            label: !i
              ? (t.red ? "赤" : "") + G.tileName(t.t) + (drawn ? " 摸入" : "")
              : undefined,
            selected,
            cl: selected ? "raised" : "",
            order: j * 4 + ((i - g.dealer + 4) % 4),
          },
        );
      });
      if (p.riichi)
        add(
          "stick" + i,
          "stick",
          i,
          ...local(0, H * 0.101),
          size * 3,
          size * 0.23,
          -90 * i,
          20,
          "",
        );
    }
    return surface;
  }
  const fan = (
    list,
    i,
    x,
    y,
    w,
    span,
    arc,
    rotation,
    group,
    hide,
    playable = false,
  ) => {
    const count = list.length,
      step = count > 1 ? Math.min(w * 0.75, (span - w) / (count - 1)) : 0;
    list.forEach((c, j) => {
      const k = j - (count - 1) / 2,
        frac = count > 1 ? (k * 2) / (count - 1) : 0;
      const selected = playable && sel.includes(c.id);
      const angle = rotation + arc * frac,
        offset = frac * frac * step * (count - 1) * arc * rad * 0.25;
      const u = k * step,
        v = offset - (selected ? Math.min(26, w * 0.22) : 0);
      const dx = u * Math.cos(rotation * rad) - v * Math.sin(rotation * rad),
        dy = u * Math.sin(rotation * rad) + v * Math.cos(rotation * rad);
      add(
        hide ? "back-" + i + "-" + j : "c" + c.id,
        group,
        i,
        x + dx,
        y + dy,
        w,
        w * 1.42,
        angle,
        15 + j,
        card(hide ? null : c),
        {
          hidden: hide,
          choice: playable ? c.id : null,
          label: playable
            ? (c.r >= 16 ? "" : ["黑桃", "红桃", "梅花", "方片"][c.s]) +
              G.rankName(c.r)
            : undefined,
          selected,
          order: j * g.players.length + i,
          cl: (selected ? "raised " : "") + (count > 5 ? "packed" : ""),
        },
      );
    });
  };
  if (id === "dd") {
    const bid = g.phase === "bid";
    const role = (i) =>
      bid ? "" : i === g.landlord ? "<strong>地主</strong>" : "农民";
    const topW = Math.min(0.087 * W, 0.124 * H, 92);
    for (let j = 0; j < 3; j++)
      add(
        "base" + j,
        "base",
        -1,
        ...point(0, -0.361).map((v, k) => (k ? v : v + (j - 1) * topW * 1.08)),
        topW,
        topW * 1.42,
        0,
        8,
        card(bid ? null : g.bottom[j]),
        { hidden: bid, order: 51 + j },
      );
    label(
      "mult",
      -1,
      cx,
      cy - H * 0.361 + topW * 0.8 + (compact ? 9 : 15),
      bid
        ? g.rob
          ? g.bidder < 0
            ? "叫地主"
            : "抢地主 × " + g.mult
          : "最高叫分 " + g.bidTop
        : "底分 " + g.bidTop + " × " + g.mult,
      "mult",
    );
    g.players.forEach((p, i) => {
      const s = i === 1 ? 1 : i === 2 ? -1 : 0;
      const [x, y] = point(s * 0.327, i ? -0.256 : 0.311);
      anchors[i] = { x, y, a: i ? (s === 1 ? -126 : 126) : 0 };
      const w = i
        ? Math.min(W * 0.079, H * 0.102)
        : Math.min(width * 0.133, H * 0.193, 152);
      fan(
        [...p.cards].reverse(),
        i,
        x,
        y,
        w,
        i ? W * 0.25 : Math.min(width * 0.953, H * 1.885),
        i ? 15 : 4,
        i ? -s * 10 : 0,
        "hand",
        i !== 0,
        i === 0,
      );
      const info = `<b>${identity(p)}</b> ${role(i)} <em>${p.cards.length} 张</em>${!i ? "　" + g.score[i] + " 分" : ""}`;
      label(
        "seat" + i,
        i,
        x,
        cy + H * (i ? -0.415 : 0.092),
        info,
        "ddname " + (g.turn === i ? "active" : ""),
      );
      if (p.action && i !== g.last && (bid || p.action === "过"))
        label(
          "said" + i,
          i,
          i ? x : cx + Math.min(W * 0.3, 175),
          cy + H * (i ? -0.105 : 0.092),
          bid ? p.action : "Pass",
          "said",
        );
    });
    if (g.current) {
      const i = g.last,
        s = i === 1 ? 1 : i === 2 ? -1 : 0;
      const [x, y] = point(s * 0.092, -0.035);
      const played = g.current.cards;
      const wide = played.length > 8;
      const w = Math.min(H * 0.121, W * (wide ? 0.088 : 0.115), 90);
      fan(
        [...played].reverse(),
        i,
        wide ? cx : x,
        y - H * 0.008,
        w,
        W * (wide ? 0.89 : 0.44),
        2,
        -s * 4,
        "play",
        false,
      );
      label(
        "combo",
        i,
        cx,
        cy - H * 0.16,
        g.players[i].name + " · " + G.ddNames[g.current.combo.type],
        "combo",
      );
    } else
      label(
        "free",
        -1,
        cx,
        cy - H * 0.022,
        bid
          ? g.bidder < 0
            ? ""
            : g.players[g.bidder].name + " 领先"
          : "自由出牌",
        "free",
      );
    return surface;
  }
  // Clockwise from the near seat. The heads-up button also posts the small blind.
  const { chips } = require("./art/chips");
  const widePos = {
    2: [[0, -0.36]],
    3: [
      [-0.301, -0.275],
      [0.301, -0.275],
    ],
    4: [
      [-0.392, 0.048],
      [0, -0.36],
      [0.392, 0.048],
    ],
    5: [
      [-0.384, 0.128],
      [-0.297, -0.245],
      [0.297, -0.245],
      [0.384, 0.128],
    ],
    6: [
      [-0.384, 0.128],
      [-0.319, -0.224],
      [0, -0.36],
      [0.319, -0.224],
      [0.384, 0.128],
    ],
  };
  const highPos = {
    2: [[0, -0.36]],
    3: [
      [-0.292, -0.28],
      [0.292, -0.28],
    ],
    4: [
      [-0.324, 0.245],
      [0, -0.35],
      [0.324, 0.245],
    ],
    5: [
      [-0.324, 0.245],
      [-0.312, -0.241],
      [0.312, -0.241],
      [0.324, 0.245],
    ],
    6: [
      [-0.324, 0.245],
      [-0.312, -0.241],
      [0, -0.373],
      [0.312, -0.241],
      [0.324, 0.245],
    ],
  };
  const narrow = W / H < 1.5;
  const positions = [[0, 0.337], ...(narrow ? highPos : widePos)[g.n]];
  const sb = g.blinds?.sb ?? (g.n === 2 ? g.dealer : (g.dealer + 1) % g.n),
    bb = g.blinds?.bb ?? (sb + 1) % g.n;
  const cw = Math.min((narrow ? 0.125 : 0.07) * W, 0.141 * H, 105),
    boardY = cy;
  surface.chipSize = Math.max(19, Math.min(H * 0.086, W * 0.068, 58));
  surface.bank = [];
  surface.wagers = [];
  const packetW = Math.min(H * 0.094, W * 0.077);
  const packet = (key, x, a, z) =>
    add(key, "pack", -1, x, cy, packetW, packetW * 1.42, a, z, card(null));
  surface.packet = packet("pack", cx - W * (narrow ? 0.427 : 0.235), -8, 7);
  surface.burn = { x: cx + W * (narrow ? 0.427 : 0.235), y: cy, a: 12 };
  if (g.board.length || g.players.some((p) => p.fold && p.cards.length))
    packet("muck", surface.burn.x, surface.burn.a, 6);
  for (let j = 0; j < 5; j++) {
    const x = cx + (j - 2) * cw * 1.075;
    add("slot" + j, "slot", -1, x, boardY, cw, cw * 1.42, 0, 3, "");
    if (g.board[j])
      add(
        "board" + j,
        "board",
        -1,
        x,
        boardY,
        cw,
        cw * 1.42,
        0,
        6 + j,
        card(g.board[j]),
        { order: j },
      );
  }
  const chip = (value) => `<b>${value}</b>${chips(value)}`;
  label(
    "pot",
    -1,
    cx + Math.min(H * 0.073, 46),
    cy - (narrow ? 0.164 : 0.17) * H,
    chip(g.pot()),
    "pool",
  );
  label(
    "street",
    -1,
    cx,
    cy + H * 0.151,
    { pre: "翻牌前", flop: "翻牌", turn: "转牌", river: "河牌" }[g.phase] +
      (g.blinds?.level
        ? " · 第 " + g.round + " 手 · Lv." + g.blinds.level
        : "") +
      "　·　" +
      (g.blinds?.small ?? 5) +
      " / " +
      (g.blinds?.big ?? 10),
    "street",
  );
  positions.forEach(([u, v], i) => {
    const p = g.players[i],
      [x, y] = point(u, v);
    const w = Math.min(
      W * (i ? 0.086 : 0.15),
      H * (i ? 0.104 : 0.152),
      i ? 78 : 114,
    );
    const near = !i;
    anchors[i] = { x, y, a: Math.atan2(-u * W, v * H) / rad };
    const reveal = g.done && !p.fold && g.live().length > 1;
    const badges =
      (g.dealer === i ? "<i>D</i>" : "") +
      (i === sb ? "小盲" : i === bb ? "大盲" : "");
    const faceY = y - (near ? H * 0.024 : w * 0.47);
    const tagY = y + (near ? H * 0.126 : w * 0.92);
    const action = g.places?.[i]
      ? g.champion === i
        ? "冠军"
        : "第 " + g.places[i] + " 名"
      : reveal
        ? G.pokerNames[g.results[i]?.[0] ?? 0]
        : p.fold
          ? "弃牌"
          : !p.stack && !g.done
            ? "全下"
            : /^[大小]盲/.test(p.action)
              ? ""
              : p.action.replace(/至?\s+\d+$/, "");
    // Keep both landing sites even on a terminal revision, where the
    // emptied wager or all-in stack no longer has a static representation.
    const side = Math.sign(u) || 1;
    const stockX = x + (!u ? side : -side) * w * 1.55;
    const stockY = narrow && near ? cy + H * 0.411 : faceY;
    const [bx, by] = !u
      ? point(narrow ? -0.278 : -0.15, near ? 0.31 : -0.36)
      : point(
          side * (narrow ? 0.291 : v < 0 ? 0.181 : 0.235),
          narrow ? (v < 0 ? -0.105 : 0.095) : v < 0 ? -0.183 : 0.234,
        );
    surface.bank[i] = { x: stockX, y: stockY };
    surface.wagers[i] = { x: bx, y: by };
    if (p.stack > 0) {
      label(
        "stack" + i,
        i,
        stockX,
        stockY,
        chips(p.stack, p.stack >= 5000 ? 5000 : 500),
        "stock" + (p.fold ? " muted" : ""),
      );
    }
    label(
      "seat" + i,
      i,
      x,
      tagY,
      `<div>${badges} <b>${identity(p)}</b> <em>${p.stack}</em></div>${action ? "<span>" + action + "</span>" : ""}`,
      "pname " +
        (near ? "hero " : "") +
        (!u ? "axial " : "") +
        (i === g.turn ? "active " : "") +
        (p.fold ? "muted" : ""),
    );
    if (!p.fold) {
      p.cards.forEach((c, j) => {
        const hidden = !!i && !reveal;
        add(
          hidden ? "back-" + i + "-" + j : "c" + c.id,
          "hand",
          i,
          x + (j - 0.5) * w * 0.81,
          faceY,
          w,
          w * 1.42,
          (j - 0.5) * 14,
          15 + j,
          card(hidden ? null : c),
          {
            hidden,
            order: j * g.n + ((i - g.dealer + g.n - 1) % g.n),
          },
        );
      });
    }
    if (p.bet && !g.done)
      label("bet" + i, i, bx, by, chip(p.bet), "bet" + (u < 0 ? " west" : ""));
  });
  return surface;
}
module.exports = { layout, wallSlots, axis, exposed, backTile };
