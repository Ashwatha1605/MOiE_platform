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
        aria-label="Shared Notification Bell"
        title="Shared COE Hub & MOiE Notifications"
      >
        <Bell size={18} />
        {unread > 0 && <span className="bell-count">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <div className="bell-popover">
          <div
            style={{
              padding: "14px 16px",
              borderBottom: "1px solid var(--border-subtle)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 14 }}>
              <Sparkles size={15} color="#4f46e5" />
              <span>Notifications</span>
              {unread > 0 && <span className="badge badge-indigo">{unread} new</span>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: "5px 8px", fontSize: 12 }}
                onClick={handleMarkAllRead}
                disabled={loading || unread === 0}
                title="Mark all as read"
              >
                <CheckCheck size={14} /> Read all
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: "5px 8px", fontSize: 12 }}
                onClick={handleClearAll}
                disabled={loading || items.length === 0}
                title="Clear all notifications"
              >
                <Trash2 size={14} /> Clear
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
              All caught up! New COE Hub & MOiE mentoring updates appear here.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {items.map((n) => {
                const isUnread = n.status !== "READ";
                return (
                  <div
                    key={n.id}
                    onClick={() => handleItemClick(n)}
                    style={{
                      padding: "12px 16px",
                      borderBottom: "1px solid rgba(255,255,255,0.06)",
                      background: isUnread ? "rgba(99,102,241,0.12)" : "transparent",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        {isUnread && (
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              background: "#4f46e5",
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <span style={{ fontWeight: 600, fontSize: 13, color: "var(--text-primary)" }}>
                          {n.title}
                        </span>
                      </div>
                      {n.body && (
                        <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.4 }}>
                          {n.body}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDismiss(n.id, e)}
                      aria-label="Dismiss notification"
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                        padding: 2,
                      }}
                    >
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
