import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Dock,
  EyeOff,
  GripVertical,
  Minus,
  PictureInPicture2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import useMedia from "../lib/useMedia";

/* ──────────────────────────────────────────────────────────────────────────
   WidgetBoard — a 12-column board whose widgets the user can rearrange.

   · Reorder   drag the grip (or focus it and use the arrow keys)
   · Resize    drag the bottom-right corner, or use the − / + buttons (¼ … Full)
   · Float     pop a widget out into a free window: drag it anywhere, resize it,
               minimise it, stack it over the page; dock it back whenever
   · Hide      remove a widget; bring it back from the library strip

   The layout is a UI preference only. It is stored in this browser, per user and per
   board (`moie.widgets.v1:<user>:<board>`), and never contains any widget data.
   A server-synced preference (e.g. PATCH /me/preferences) would be the natural next step.

   Widgets are described by the page: { id, title, tone, span, minSpan?, available?, render }.
   Pages keep ownership of their data and handlers; the board only owns the layout.
   ────────────────────────────────────────────────────────────────────────── */

const SPANS = [3, 4, 6, 8, 12];
const SPAN_LABEL = { 3: "¼", 4: "⅓", 5: "5/12", 6: "½", 7: "7/12", 8: "⅔", 9: "¾", 10: "5/6", 11: "11/12", 12: "Full" };
const TOP_INSET = 64; // floating windows never slide under the topbar
const FLOAT_MIN_W = 300;
const FLOAT_MIN_H = 150;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), Math.max(lo, hi));

/* ── persistence ─────────────────────────────────────────────────────────── */

const storageKey = (userId, boardId) => `moie.widgets.v1:${userId || "anon"}:${boardId}`;

function readSaved(key) {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || "null");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function useSavedLayout(key) {
  const [state, setState] = useState(() => ({ key, saved: readSaved(key) }));
  let current = state;
  if (state.key !== key) {
    // signed in as someone else / different board: load that layout instead
    current = { key, saved: readSaved(key) };
    setState(current);
  }
  const latest = useRef(current);
  latest.current = current;

  const update = useCallback((fn) => setState((s) => ({ key: s.key, saved: fn(s.saved) })), []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(current.key, JSON.stringify(current.saved));
      } catch {
        /* storage unavailable or full: the layout just won't persist */
      }
    }, 150);
    return () => window.clearTimeout(t);
  }, [current]);

  // flush a write that was still waiting when the page unmounted
  useEffect(
    () => () => {
      try {
        window.localStorage.setItem(latest.current.key, JSON.stringify(latest.current.saved));
      } catch {
        /* ignore */
      }
    },
    [],
  );

  return [current.saved, update];
}

const normOrder = (saved, ids) => {
  const have = (saved.order || []).filter((id) => ids.includes(id));
  return [...have, ...ids.filter((id) => !have.includes(id))];
};

const moveRelative = (order, id, targetId, after) => {
  const rest = order.filter((x) => x !== id);
  const at = rest.indexOf(targetId);
  rest.splice(after ? at + 1 : at, 0, id);
  return rest;
};

/* ── floating window ─────────────────────────────────────────────────────── */

function FloatWindow({ def, geom, onPatch, onFront, onDock, onHide }) {
  const drag = useRef(null);
  const liveRef = useRef(null);
  const [live, setLive] = useState(null);
  const g = live || geom;

  // keep the window reachable when the viewport shrinks
  useEffect(() => {
    const fit = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = clamp(geom.w, FLOAT_MIN_W, vw - 8);
      const x = clamp(geom.x, 8 - w + 120, vw - 120);
      const y = clamp(geom.y, TOP_INSET, vh - 48);
      if (w !== geom.w || x !== geom.x || y !== geom.y) onPatch({ w, x, y });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [geom.w, geom.x, geom.y, onPatch]);

  const begin = (mode) => (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (mode === "move" && e.target.closest("button")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    onFront();
    drag.current = { mode, sx: e.clientX, sy: e.clientY, g: { ...g } };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const next =
      d.mode === "move"
        ? { ...d.g, x: clamp(d.g.x + dx, 120 - d.g.w, vw - 120), y: clamp(d.g.y + dy, TOP_INSET, vh - 48) }
        : { ...d.g, w: clamp(d.g.w + dx, FLOAT_MIN_W, vw - d.g.x - 4), h: clamp(d.g.h + dy, FLOAT_MIN_H, vh - d.g.y - 4) };
    liveRef.current = next;
    setLive(next);
  };
  const end = () => {
    if (drag.current && liveRef.current) onPatch(liveRef.current);
    drag.current = null;
    liveRef.current = null;
    setLive(null);
  };
  const onKey = (e) => {
    const step = e.shiftKey ? 64 : 16;
    const dirs = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    onPatch({
      x: clamp(geom.x + d[0], 120 - geom.w, window.innerWidth - 120),
      y: clamp(geom.y + d[1], TOP_INSET, window.innerHeight - 48),
    });
  };

  return (
    <div
      className={`wb-float${g.min ? " is-min" : ""}${live ? " is-moving" : ""}`}
      data-tone={def.tone}
      role="group"
      aria-label={`Floating widget: ${def.title}`}
      style={{
        transform: `translate3d(${g.x}px, ${g.y}px, 0)`,
        width: g.w,
        height: g.min ? undefined : g.h,
        zIndex: geom.z,
      }}
      onPointerDown={onFront}
    >
      <div
        className="wb-float-bar"
        tabIndex={0}
        aria-label={`${def.title}. Drag to move, or use the arrow keys.`}
        onPointerDown={begin("move")}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={onKey}
      >
        <GripVertical size={15} className="wb-grip-ico" aria-hidden="true" />
        <span className="wb-float-title">{def.title}</span>
        <button
          type="button"
          className="wb-ico-btn"
          onClick={() => onPatch({ min: !geom.min })}
          aria-label={geom.min ? "Expand widget" : "Minimise widget"}
          title={geom.min ? "Expand" : "Minimise"}
        >
          {geom.min ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
        <button type="button" className="wb-ico-btn" onClick={onDock} aria-label="Dock back into the page" title="Dock back into the page">
          <Dock size={14} />
        </button>
        <button type="button" className="wb-ico-btn" onClick={onHide} aria-label="Hide widget" title="Hide">
          <X size={14} />
        </button>
      </div>
      {!g.min && (
        <>
          <div className="wb-float-body">{def.render()}</div>
          <span
            className="wb-resize is-float"
            role="presentation"
            onPointerDown={begin("resize")}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
        </>
      )}
    </div>
  );
}

/* ── board ───────────────────────────────────────────────────────────────── */

export default function WidgetBoard({ boardId, userId, widgets, hint }) {
  const key = storageKey(userId, boardId);
  const [saved, update] = useSavedLayout(key);
  const [editing, setEditing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [draggingId, setDraggingId] = useState(null);
  const [announce, setAnnounce] = useState("");

  const phone = useMedia("(max-width: 760px)");
  const narrow = useMedia("(max-width: 1100px)");
  const reduced = useMedia("(prefers-reduced-motion: reduce)");

  const defs = useMemo(() => widgets.filter((w) => w.available !== false), [widgets]);
  const ids = useMemo(() => defs.map((d) => d.id), [defs]);
  const byId = useMemo(() => new Map(defs.map((d) => [d.id, d])), [defs]);
  const idsRef = useRef(ids);
  idsRef.current = ids;

  const order = useMemo(() => normOrder(saved, ids), [saved, ids]);
  const hidden = useMemo(() => new Set((saved.hidden || []).filter((id) => ids.includes(id))), [saved.hidden, ids]);
  const floats = saved.floats || {};
  const gridIds = order.filter((id) => !hidden.has(id) && !floats[id]);
  const floatIds = order.filter((id) => !hidden.has(id) && floats[id]);
  const hiddenIds = order.filter((id) => hidden.has(id));
  const gridIdsRef = useRef(gridIds);
  gridIdsRef.current = gridIds;

  const spanOf = (id) => clamp(Number(saved.span?.[id] ?? byId.get(id)?.span ?? 6), byId.get(id)?.minSpan ?? 3, 12);

  const gridRef = useRef(null);
  const itemRefs = useRef(new Map());
  const flipRef = useRef(null);
  const zRef = useRef(Math.max(1, ...Object.values(floats).map((f) => f.z || 1)));
  const drag = useRef(null);
  const focusGrip = useRef(null);

  const say = (msg) => setAnnounce(msg);

  /* FLIP: neighbours glide to their new cell instead of jumping */
  const captureRects = () => {
    const m = new Map();
    itemRefs.current.forEach((el, id) => m.set(id, el.getBoundingClientRect()));
    return m;
  };
  const mutate = (fn) => {
    flipRef.current = captureRects();
    update(fn);
  };
  useLayoutEffect(() => {
    const before = flipRef.current;
    if (!before) return;
    flipRef.current = null;
    if (reduced) return;
    itemRefs.current.forEach((el, id) => {
      if (drag.current?.id === id) return;
      const b = before.get(id);
      if (!b || !el.animate) return;
      const a = el.getBoundingClientRect();
      const dx = b.left - a.left;
      const dy = b.top - a.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 300, easing: EASE });
    });
    if (drag.current) placeDragged();
    if (focusGrip.current) {
      document.querySelector(`[data-grip="${focusGrip.current}"]`)?.focus();
      focusGrip.current = null;
    }
  });

  /* ── layout actions ── */
  const setSpan = (id, n) => mutate((s) => ({ ...s, span: { ...(s.span || {}), [id]: n } }));
  const stepSpan = (id, dir) => {
    const cur = spanOf(id);
    const min = byId.get(id)?.minSpan ?? 3;
    const next = dir > 0 ? SPANS.find((n) => n > cur) : [...SPANS].reverse().find((n) => n < cur);
    if (next && next >= min) {
      setSpan(id, next);
      say(`${byId.get(id).title} is now ${SPAN_LABEL[next]} width`);
    }
  };
  const hideWidget = (id) => {
    mutate((s) => {
      const f = { ...(s.floats || {}) };
      delete f[id];
      return { ...s, hidden: [...new Set([...(s.hidden || []), id])], floats: f };
    });
    say(`${byId.get(id).title} hidden`);
  };
  const showWidget = (id) => {
    mutate((s) => {
      const f = { ...(s.floats || {}) };
      delete f[id];
      return { ...s, hidden: (s.hidden || []).filter((x) => x !== id), floats: f };
    });
    say(`${byId.get(id).title} added back to the board`);
  };
  const dockWidget = (id) => {
    mutate((s) => {
      const f = { ...(s.floats || {}) };
      delete f[id];
      return { ...s, floats: f };
    });
    say(`${byId.get(id).title} docked`);
  };
  const patchFloat = useCallback(
    (id, patch) => update((s) => (s.floats?.[id] ? { ...s, floats: { ...s.floats, [id]: { ...s.floats[id], ...patch } } } : s)),
    [update],
  );
  const frontFloat = (id) => {
    if (floats[id]?.z === zRef.current) return;
    zRef.current += 1;
    patchFloat(id, { z: zRef.current });
  };
  const popOut = (id) => {
    const r = itemRefs.current.get(id)?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = clamp(Math.round(r?.width ?? 480), FLOAT_MIN_W, Math.min(720, vw - 24));
    const h = clamp(Math.round(r?.height ?? 360), 220, Math.min(560, vh - TOP_INSET - 24));
    const x = clamp(Math.round((r?.left ?? 80) + 24), 8, vw - w - 8);
    const y = clamp(Math.round((r?.top ?? 120) + 24), TOP_INSET, vh - h - 8);
    zRef.current += 1;
    mutate((s) => ({ ...s, floats: { ...(s.floats || {}), [id]: { x, y, w, h, min: false, z: zRef.current } } }));
    say(`${byId.get(id).title} is now a floating window`);
  };
  const dockAll = () => mutate((s) => ({ ...s, floats: {} }));
  const resetLayout = () => {
    mutate(() => ({}));
    setConfirmReset(false);
    say("Layout reset to the default");
  };
  const moveBy = (id, delta) => {
    const list = gridIdsRef.current;
    const from = list.indexOf(id);
    const to = from + delta;
    if (to < 0 || to >= list.length) return;
    mutate((s) => ({ ...s, order: moveRelative(normOrder(s, idsRef.current), id, list[to], delta > 0) }));
    focusGrip.current = id;
    say(`${byId.get(id).title} moved to position ${to + 1} of ${list.length}`);
  };

  /* ── pointer drag (reorder) ── */
  const placeDragged = () => {
    const d = drag.current;
    const el = d && itemRefs.current.get(d.id);
    if (!el) return;
    el.style.transform = "none";
    const base = el.getBoundingClientRect();
    el.style.transform = `translate(${d.x - d.gx - base.left}px, ${d.y - d.gy - base.top}px) scale(1.012)`;
  };
  const trySwap = () => {
    const d = drag.current;
    if (!d || performance.now() - d.swapAt < 170) return;
    const list = gridIdsRef.current;
    const from = list.indexOf(d.id);
    for (const id of list) {
      if (id === d.id) continue;
      const el = itemRefs.current.get(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const ix = r.width * 0.18;
      const iy = Math.min(r.height * 0.22, 70);
      if (d.x > r.left + ix && d.x < r.right - ix && d.y > r.top + iy && d.y < r.bottom - iy) {
        const to = list.indexOf(id);
        d.swapAt = performance.now();
        mutate((s) => ({ ...s, order: moveRelative(normOrder(s, idsRef.current), d.id, id, from < to) }));
        return;
      }
    }
  };
  const loop = () => {
    const d = drag.current;
    if (!d) return;
    const vh = window.innerHeight;
    const dy = d.y < 90 ? -Math.ceil((90 - d.y) / 6) : d.y > vh - 90 ? Math.ceil((d.y - (vh - 90)) / 6) : 0;
    if (dy) {
      window.scrollBy(0, dy);
      placeDragged();
      trySwap();
    }
    d.raf = requestAnimationFrame(loop);
  };
  const startDrag = (e, id) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = itemRefs.current.get(id);
    if (!el) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    drag.current = { id, x: e.clientX, y: e.clientY, gx: e.clientX - r.left, gy: e.clientY - r.top, swapAt: 0, raf: 0 };
    setDraggingId(id);
    placeDragged();
    drag.current.raf = requestAnimationFrame(loop);
  };
  const moveDrag = (e) => {
    const d = drag.current;
    if (!d) return;
    d.x = e.clientX;
    d.y = e.clientY;
    placeDragged();
    trySwap();
  };
  const endDrag = () => {
    const d = drag.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    const el = itemRefs.current.get(d.id);
    if (el) {
      const from = el.style.transform;
      el.style.transform = "";
      if (!reduced && from && el.animate) el.animate([{ transform: from }, { transform: "none" }], { duration: 260, easing: EASE });
    }
    const pos = gridIdsRef.current.indexOf(d.id) + 1;
    drag.current = null;
    setDraggingId(null);
    say(`${byId.get(d.id)?.title} placed at position ${pos}`);
  };
  useEffect(() => () => drag.current && cancelAnimationFrame(drag.current.raf), []);

  /* ── pointer drag (resize) ── */
  const resize = useRef(null);
  const startResize = (e, id) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { id };
  };
  const moveResize = (e) => {
    const r = resize.current;
    const grid = gridRef.current;
    const el = r && itemRefs.current.get(r.id);
    if (!grid || !el) return;
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
    const colW = (grid.getBoundingClientRect().width - gap * 11) / 12;
    const min = byId.get(r.id)?.minSpan ?? 3;
    const n = clamp(Math.round((e.clientX - el.getBoundingClientRect().left + gap) / (colW + gap)), min, 12);
    if (n !== spanOf(r.id)) setSpan(r.id, n);
  };
  const endResize = () => {
    if (resize.current) say(`${byId.get(resize.current.id)?.title} resized to ${SPAN_LABEL[spanOf(resize.current.id)]} width`);
    resize.current = null;
  };

  const canFloat = !phone;
  const canResize = !narrow;
  const floatLayer = typeof document !== "undefined" ? document.getElementById("float-layer") : null;
  const away = [...hiddenIds, ...floatIds];
  const touched = hiddenIds.length > 0 || floatIds.length > 0 || Object.keys(saved.span || {}).length > 0 || (saved.order || []).length > 0;

  useEffect(() => {
    if (!confirmReset) return undefined;
    const t = window.setTimeout(() => setConfirmReset(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmReset]);

  return (
    <div className={`wb${editing ? " is-editing" : ""}`}>
      <div className="wb-toolbar" role="toolbar" aria-label="Widget layout">
        {editing ? (
          <>
            <span className="wb-hint">{hint || "Drag the grip to move · drag the corner or use − / + to resize · pop out to float"}</span>
            <div className="wb-actions">
              <button
                type="button"
                className={`btn btn-sm ${confirmReset ? "btn-danger" : "btn-ghost"}`}
                disabled={!touched}
                onClick={() => (confirmReset ? resetLayout() : setConfirmReset(true))}
              >
                <RotateCcw size={13} /> {confirmReset ? "Confirm reset" : "Reset layout"}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(false)}>
                <Check size={13} /> Done
              </button>
            </div>
          </>
        ) : (
          <div className="wb-actions">
            {floatIds.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={dockAll}>
                <Dock size={13} /> Dock {floatIds.length} floating
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
              <SlidersHorizontal size={13} /> Customize layout
            </button>
          </div>
        )}
      </div>

      {editing && away.length > 0 && (
        <div className="wb-library" aria-label="Widgets that are hidden or floating">
          <span className="wb-lib-label">Off the board</span>
          {hiddenIds.map((id) => (
            <button key={id} type="button" className="wb-chip" data-tone={byId.get(id).tone} onClick={() => showWidget(id)}>
              <Plus size={12} /> {byId.get(id).title}
            </button>
          ))}
          {floatIds.map((id) => (
            <button
              key={id}
              type="button"
              className="wb-chip is-float"
              data-tone={byId.get(id).tone}
              onClick={() => dockWidget(id)}
              title="Floating — click to dock"
            >
              <Dock size={12} /> {byId.get(id).title}
            </button>
          ))}
        </div>
      )}

      <div ref={gridRef} className="wb-grid stagger">
        {gridIds.map((id, i) => {
          const def = byId.get(id);
          const span = spanOf(id);
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) itemRefs.current.set(id, el);
                else itemRefs.current.delete(id);
              }}
              className={`wb-item${draggingId === id ? " is-dragging" : ""}`}
              data-tone={def.tone}
              style={{ "--span": span, "--span-md": span <= 4 ? 6 : 12 }}
            >
              {editing && (
                <div className="wb-bar">
                  <button
                    type="button"
                    className="wb-grip"
                    data-grip={id}
                    aria-label={`Move ${def.title}. Press an arrow key to reorder.`}
                    title="Drag to move"
                    onPointerDown={(e) => !phone && startDrag(e, id)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onKeyDown={(e) => {
                      const d = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
                      if (!d) return;
                      e.preventDefault();
                      moveBy(id, d);
                    }}
                  >
                    <GripVertical size={16} />
                  </button>
                  <span className="wb-title">{def.title}</span>
                  {phone && (
                    <span className="wb-size">
                      <button
                        type="button"
                        className="wb-ico-btn"
                        onClick={() => moveBy(id, -1)}
                        disabled={i === 0}
                        aria-label={`Move ${def.title} up`}
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="wb-ico-btn"
                        onClick={() => moveBy(id, 1)}
                        disabled={i === gridIds.length - 1}
                        aria-label={`Move ${def.title} down`}
                      >
                        <ChevronDown size={14} />
                      </button>
                    </span>
                  )}
                  {canResize && (
                    <span className="wb-size" role="group" aria-label={`${def.title} width`}>
                      <button
                        type="button"
                        className="wb-ico-btn"
                        onClick={() => stepSpan(id, -1)}
                        disabled={span <= (def.minSpan ?? 3)}
                        aria-label="Narrower"
                      >
                        <Minus size={13} />
                      </button>
                      <output className="wb-span">{SPAN_LABEL[span]}</output>
                      <button type="button" className="wb-ico-btn" onClick={() => stepSpan(id, 1)} disabled={span >= 12} aria-label="Wider">
                        <Plus size={13} />
                      </button>
                    </span>
                  )}
                  {canFloat && (
                    <button
                      type="button"
                      className="wb-ico-btn"
                      onClick={() => popOut(id)}
                      aria-label={`Pop ${def.title} out as a floating window`}
                      title="Float"
                    >
                      <PictureInPicture2 size={14} />
                    </button>
                  )}
                  <button type="button" className="wb-ico-btn" onClick={() => hideWidget(id)} aria-label={`Hide ${def.title}`} title="Hide">
                    <EyeOff size={14} />
                  </button>
                </div>
              )}
              <div className="wb-content">{def.render()}</div>
              {editing && canResize && (
                <span
                  className="wb-resize"
                  role="presentation"
                  title="Drag to resize"
                  onPointerDown={(e) => startResize(e, id)}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  onPointerCancel={endResize}
                />
              )}
            </div>
          );
        })}
      </div>

      {gridIds.length === 0 && (
        <div className="wb-empty">
          {floatIds.length > 0 ? "Every widget is floating. Dock them to bring them back into the page." : "No widgets on this board."}{" "}
          {touched && (
            <button type="button" className="link-btn" onClick={resetLayout}>
              Reset layout
            </button>
          )}
        </div>
      )}

      {canFloat &&
        floatIds.map((id) => {
          const node = (
            <FloatWindow
              key={id}
              def={byId.get(id)}
              geom={floats[id]}
              onPatch={(p) => patchFloat(id, p)}
              onFront={() => frontFloat(id)}
              onDock={() => dockWidget(id)}
              onHide={() => hideWidget(id)}
            />
          );
          return floatLayer ? createPortal(node, floatLayer, id) : node;
        })}

      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}
