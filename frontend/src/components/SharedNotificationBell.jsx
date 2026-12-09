import React, { useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, Trash2, X, Sparkles } from "lucide-react";
import { api } from "../api/client";

export default function SharedNotificationBell({ onDeepLink }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);

  const refresh = async () => {
    try {
      const [notes, count] = await Promise.all([
        api.listNotifications(),
        api.unreadCount(),
      ]);
      setItems(Array.isArray(notes) ? notes : []);
      setUnread(count?.unread || 0);
    } catch {
      // ignore transient poll failures
    }
  };

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onDocClick = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) refresh();
  };

  const handleMarkAllRead = async () => {
    setLoading(true);
    try {
      await api.markNotificationsRead([]);
      await refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleDismiss = async (id, e) => {
    e.stopPropagation();
    await api.dismissNotification(id);
    await refresh();
  };

  const handleClearAll = async () => {
    setLoading(true);
    try {
      await api.clearNotifications();
      await refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleItemClick = async (note) => {
    if (note.status !== "READ") {
      await api.markNotificationsRead([note.id]);
      refresh();
    }
    const link = note?.metadata_?.deep_link;
    if (link && onDeepLink) {
      onDeepLink(link);
      setOpen(false);
    }
  };

  return (
    <div className="bell-wrapper" ref={boxRef}>
      <button
        type="button"
        className="bell-btn"
        onClick={handleToggle}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Shared COE Hub & MOiE notifications"
      >
        <Bell size={18} />
        {unread > 0 && <span className="bell-count">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <div className="bell-popover" role="dialog" aria-label="Notifications">
          <div className="bp-head">
            <div className="row" style={{ gap: 8 }}>
              <Sparkles size={15} color="var(--violet-400)" />
              <b>Notifications</b>
              {unread > 0 && <span className="tag" data-tone="violet">{unread} new</span>}
            </div>
            <div className="row" style={{ gap: 2 }}>
              <button type="button" className="btn btn-ghost btn-xs" onClick={handleMarkAllRead} disabled={loading || unread === 0} title="Mark all as read">
                <CheckCheck size={13} /> Read all
              </button>
              <button type="button" className="btn btn-ghost btn-xs" onClick={handleClearAll} disabled={loading || items.length === 0} title="Clear all notifications">
                <Trash2 size={13} /> Clear
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}>
              <p>All caught up. New COE Hub &amp; MOiE mentoring updates appear here.</p>
            </div>
          ) : (
            <div className="bell-list">
              {items.map((n) => {
                const isUnread = n.status !== "READ";
                return (
                  <div
                    key={n.id}
                    className={`bell-item ${isUnread ? "unread" : ""}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleItemClick(n)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleItemClick(n);
                      }
                    }}
                  >
                    <div className="grow">
                      <div className="row" style={{ gap: 7, flexWrap: "nowrap" }}>
                        {isUnread && <span className="dot" data-tone="violet" aria-label="Unread" />}
                        <span className="bell-title">{n.title}</span>
                      </div>
                      {n.body && <p className="bell-body">{n.body}</p>}
                    </div>
                    <button type="button" className="mini-btn" onClick={(e) => handleDismiss(n.id, e)} aria-label="Dismiss notification">
                      <X size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
