import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  Compass,
  Copy,
  GitBranch,
  Lock,
  MessageSquare,
  PanelLeft,
  Pencil,
  Search,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Target,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { api } from "../api/client";

const PROMPT_CARDS = {
  career: [
    {
      icon: Target,
      title: "Plan this week's focus",
      text: "What should I focus on this week based on my COE Hub tasks?",
    },
    {
      icon: Zap,
      title: "Close my top skill gap",
      text: "How can I close my top skill gap faster with my current sprint work?",
    },
    {
      icon: Compass,
      title: "Unblock & sharpen QA craft",
      text: "Summarize my recent blockers and suggest a focused 30-min drill.",
    },
    {
      icon: BookOpen,
      title: "Next iTransform step",
      text: "Which iTransform course or lab should I tackle next and why?",
    },
  ],
  personal: [
    {
      icon: Sparkles,
      title: "Build a skincare routine",
      text: "I want to build a skincare routine — suggest courses, products, goals, and daily tasks.",
    },
    {
      icon: Zap,
      title: "Develop my gaming skill",
      text: "I want to develop my competitive gaming skill — recommend courses, gear, goals, and practice tasks.",
    },
    {
      icon: Target,
      title: "Healthy food & fitness routine",
      text: "Help me build a healthy eating and daily fitness routine with concrete tasks.",
    },
    {
      icon: BookOpen,
      title: "Learn a new skill",
      text: "I want to learn a new personal skill in 30 days — give me courses, tools, milestones, and daily tasks.",
    },
  ],
  lead_team_query: [
    {
      icon: Sparkles,
      title: "Weekly accomplishments",
      text: "What did this teammate accomplish in the last 14 days?",
    },
    {
      icon: Compass,
      title: "Check blockers & risks",
      text: "Where is this teammate blocked or needing targeted coaching?",
    },
    {
      icon: Target,
      title: "Next stretch allocation",
      text: "Suggest the best next stretch task to accelerate their growth.",
    },
    {
      icon: BookOpen,
      title: "Upskilling recommendation",
      text: "Recommend an iTransform course matched to their current skill gaps.",
    },
  ],
};

function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedMarkdown({ content }) {
  const lines = String(content || "").split("\n");
  const blocks = [];
  let currentList = [];

  const flushList = () => {
    if (currentList.length > 0) {
      blocks.push({ type: "ul", items: currentList });
      currentList = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (line.startsWith("### ") || line.startsWith("## ") || line.startsWith("# ")) {
      flushList();
      blocks.push({ type: "h", text: line.replace(/^#{1,3}\s+/, "") });
    } else if (line.startsWith("- ") || line.startsWith("• ") || line.startsWith("* ")) {
      currentList.push(line.slice(2));
    } else {
      flushList();
      blocks.push({ type: "p", text: line });
    }
  }
  flushList();

  return (
    <div className="cgpt-assistant-body">
      {blocks.map((b, i) =>
        b.type === "ul" ? (
          <ul key={i}>
            {b.items.map((item, j) => (
              <li key={j}>{renderInline(item)}</li>
            ))}
          </ul>
        ) : b.type === "h" ? (
          <h4
            key={i}
            style={{
              margin: "12px 0 6px",
              fontSize: 13.5,
              fontWeight: 700,
              color: "#e9d5ff",
              letterSpacing: "0.01em",
            }}
          >
            {renderInline(b.text)}
          </h4>
        ) : (
          <p key={i}>{renderInline(b.text)}</p>
        )
      )}
    </div>
  );
}

export default function MentoringChat({
  scope = "career",
  subjectUserId = null,
  subjectName = "",
  coeProjectId = null,
  compact = false,
  onActionExecuted,
}) {
  const [threads, setThreads] = useState([]);
  const [activeThreadId, setActiveThreadId] = useState(null);
  const [activeMeta, setActiveMeta] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [error, setError] = useState("");
  const [actionToast, setActionToast] = useState("");
  const [showSidebar, setShowSidebar] = useState(!compact);
  const [chatSearch, setChatSearch] = useState("");
  const [executedActions, setExecutedActions] = useState({});

  // Inline naming / renaming & new-chat naming state
  const [creatingNamed, setCreatingNamed] = useState(false);
  const [newChatName, setNewChatName] = useState("");
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Branch-from-message inline prompt state
  const [branchingMsgId, setBranchingMsgId] = useState(null);
  const [branchDraftName, setBranchDraftName] = useState("");
  const [branchingBusy, setBranchingBusy] = useState(false);

  const endRef = useRef(null);

  const isPersonal = scope === "personal";
  const isLeadQuery = scope === "lead_team_query";

  const loadThreads = async (preserveActiveId = null) => {
    setError("");
    try {
      const list = await api.listThreads(scope, subjectUserId);
      setThreads(list || []);
      if (preserveActiveId && (list || []).some((t) => t.id === preserveActiveId)) {
        setActiveThreadId(preserveActiveId);
      } else if (list && list.length > 0) {
        setActiveThreadId(list[0].id);
      } else {
        const created = await api.createThread({
          scope,
          subject_user_id: subjectUserId || undefined,
          coe_project_id: coeProjectId || undefined,
          title: isLeadQuery
            ? `Ask MOiE: ${subjectName || "Teammate"}`
            : isPersonal
            ? "New Private Chat"
            : "New Career Chat",
        });
        setThreads([created]);
        setActiveThreadId(created.id);
      }
    } catch (err) {
      setError(err.message || "Unable to open mentoring chat");
    }
  };

  useEffect(() => {
    loadThreads();
  }, [scope, subjectUserId]);

  useEffect(() => {
    if (!activeThreadId) return;
    setBranchingMsgId(null);
    api
      .listMessages(activeThreadId)
      .then((res) => {
        setActiveMeta(res.thread || null);
        setMessages(res.messages || []);
      })
      .catch((err) => setError(err.message));
  }, [activeThreadId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending, streamingText]);

  // Organize threads so child branches appear nested directly under their parent
  const orderedThreads = useMemo(() => {
    const byId = new Map(threads.map((t) => [t.id, t]));
    const childrenMap = new Map();
    const roots = [];
    for (const t of threads) {
      if (t.parent_thread_id && byId.has(t.parent_thread_id)) {
        const arr = childrenMap.get(t.parent_thread_id) || [];
        arr.push(t);
        childrenMap.set(t.parent_thread_id, arr);
      } else {
        roots.push(t);
      }
    }
    const flat = [];
    const walk = (node, depth) => {
      flat.push({ ...node, depth });
      const kids = childrenMap.get(node.id) || [];
      for (const k of kids) walk(k, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    const q = chatSearch.trim().toLowerCase();
    if (!q) return flat;
    return flat.filter(
      (t) =>
        (t.title || "").toLowerCase().includes(q) ||
        (t.last_message_preview || "").toLowerCase().includes(q)
    );
  }, [threads, chatSearch]);

  const activeThread = useMemo(
    () => activeMeta || threads.find((t) => t.id === activeThreadId) || null,
    [activeMeta, threads, activeThreadId]
  );

  const showToast = (msg) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(""), 3000);
  };

  const sendText = async (text) => {
    const clean = text.trim();
    if (!clean || !activeThreadId || sending) return;
    setSending(true);
    setStreamingText("");
    setError("");
    setInput("");

    const tempUserId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: tempUserId, sender: "user", content: clean, created_at: new Date().toISOString() },
    ]);

    try {
      await api.streamMessage(activeThreadId, clean, {
        onUserSaved: (savedUser) => {
          setMessages((prev) => prev.map((m) => (m.id === tempUserId ? savedUser : m)));
        },
        onToken: (tok) => {
          setStreamingText((prev) => prev + tok);
        },
        onDone: (ev) => {
          const assistantMsg = ev.assistant_message;
          setStreamingText("");
          setMessages((prev) => [...prev, assistantMsg]);
          if (ev.thread_title) {
            setActiveMeta((prev) => (prev ? { ...prev, title: ev.thread_title } : prev));
          }
          // Refresh full chat list so message counts & previews stay synced
          api
            .listThreads(scope, subjectUserId)
            .then((fresh) => setThreads(fresh || []))
            .catch(() => {});
          if (assistantMsg?.created_items?.length > 0) {
            const labels = assistantMsg.created_items
              .map((x) =>
                x.assigned_tasks_count > 0
                  ? `${x.title} (+${x.assigned_tasks_count} tasks)`
                  : x.title
              )
              .join(", ");
            showToast(`Auto-saved to your dashboard: ${labels}`);
            if (onActionExecuted) onActionExecuted(assistantMsg.created_items);
          }
        },
      });
    } catch (err) {
      setError(err.message || "Failed to send message");
      setStreamingText("");
    } finally {
      setSending(false);
    }
  };

  const handleCreateThread = async (customTitle = "") => {
    const title =
      customTitle.trim() ||
      (isPersonal ? "New Private Chat" : isLeadQuery ? `Ask MOiE: ${subjectName}` : "New Career Chat");
    const created = await api.createThread({
      scope,
      subject_user_id: subjectUserId || undefined,
      coe_project_id: coeProjectId || undefined,
      title,
    });
    setThreads((prev) => [created, ...prev]);
    setActiveThreadId(created.id);
    setActiveMeta(created);
    setMessages([]);
    setCreatingNamed(false);
    setNewChatName("");
  };

  const startRename = (thread, e) => {
    if (e) e.stopPropagation();
    setRenamingId(thread.id);
    setRenameDraft(thread.title);
  };

  const commitRename = async (threadId) => {
    const clean = renameDraft.trim();
    setRenamingId(null);
    if (!clean) return;
    try {
      const updated = await api.renameThread(threadId, clean);
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, title: updated.title } : t)));
      if (activeThreadId === threadId) {
        setActiveMeta((prev) => (prev ? { ...prev, title: updated.title } : updated));
      }
      showToast(`Renamed chat to "${updated.title}"`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteThread = async (threadId, e) => {
    if (e) e.stopPropagation();
    try {
      await api.deleteThread(threadId);
      const remaining = threads.filter((t) => t.id !== threadId);
      setThreads(remaining);
      if (activeThreadId === threadId) {
        if (remaining.length > 0) {
          setActiveThreadId(remaining[0].id);
        } else {
          await handleCreateThread("");
        }
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const openBranchPrompt = (messageId, defaultBaseTitle) => {
    setBranchingMsgId(messageId || "__whole_thread__");
    setBranchDraftName(`Branch: ${(defaultBaseTitle || activeThread?.title || "Chat").slice(0, 36)}`);
  };

  const handleCreateBranch = async (sourceThreadId, fromMessageId = null, customName = "") => {
    setBranchingBusy(true);
    setError("");
    try {
      const payload = {
        title: customName.trim() || undefined,
        from_message_id:
          fromMessageId && fromMessageId !== "__whole_thread__" ? fromMessageId : undefined,
      };
      const res = await api.branchThread(sourceThreadId, payload);
      const newThread = res.thread;
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(newThread.id);
      setActiveMeta({ ...newThread, parent_thread_title: activeThread?.title });
      setMessages(res.messages || []);
      setBranchingMsgId(null);
      setBranchDraftName("");
      showToast(`Branched into "${newThread.title}" (${(res.messages || []).length} messages copied)`);
    } catch (err) {
      setError(err.message || "Could not create branch");
    } finally {
      setBranchingBusy(false);
    }
  };

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const handleRunAction = async (act, key) => {
    try {
      const res = await api.executeChatAction(act.action, act.payload || {});
      if (key) setExecutedActions((prev) => ({ ...prev, [key]: true }));
      const extra =
        res.assigned_tasks_count > 0 ? ` (+${res.assigned_tasks_count} starter tasks assigned)` : "";
      showToast(`Saved to your dashboard: ${res.title || act.label}${extra}`);
      if (onActionExecuted) onActionExecuted(res);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendText(input);
    }
  };

  const cards = PROMPT_CARDS[scope] || PROMPT_CARDS.career;
  const heading = isPersonal
    ? "Your private space. What's on your mind?"
    : isLeadQuery
    ? `Ask MOiE about ${subjectName || "your teammate"}`
    : "How can I accelerate your QA career today?";

  return (
    <div
      className={`cgpt-shell ${!showSidebar ? "compact" : ""}`}
      style={showSidebar && compact ? { gridTemplateColumns: "235px 1fr", height: 540 } : undefined}
    >
      {/* ChatGPT-style Left History Sidebar showing ALL chats */}
      {showSidebar && (
        <aside className="cgpt-sidebar">
          {creatingNamed ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateThread(newChatName);
              }}
              style={{ display: "flex", gap: 5 }}
            >
              <input
                autoFocus
                className="input-field"
                style={{ padding: "7px 9px", fontSize: 12.5 }}
                placeholder="Name your new chat..."
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setCreatingNamed(false);
                    setNewChatName("");
                  }
                }}
              />
              <button type="submit" className="btn btn-primary" style={{ padding: "7px 9px" }} title="Create">
                <Check size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: "7px 7px" }}
                onClick={() => {
                  setCreatingNamed(false);
                  setNewChatName("");
                }}
              >
                <X size={14} />
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="cgpt-new-btn"
              onClick={() => setCreatingNamed(true)}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Sparkles size={15} color={isPersonal ? "#7c3aed" : "#4f46e5"} />
                <span>New chat</span>
              </span>
              <SquarePen size={15} color="#64748b" />
            </button>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 11,
              fontWeight: 700,
              color: "#94a3b8",
              padding: "4px 6px 0",
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            }}
          >
            <span>All Chats ({threads.length})</span>
          </div>

          <div style={{ position: "relative" }}>
            <Search
              size={13}
              color="#71717a"
              style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }}
            />
            <input
              className="input-field"
              style={{ padding: "6px 10px 6px 30px", fontSize: 12 }}
              placeholder="Search chats..."
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
            />
          </div>

          <div className="cgpt-thread-list">
            {orderedThreads.map((t) => {
              const isBranch = Boolean(t.parent_thread_id);
              const isEditing = renamingId === t.id;
              return (
                <div
                  key={t.id}
                  className={`cgpt-thread-item ${t.id === activeThreadId ? "active" : ""} ${
                    isBranch ? "is-branch" : ""
                  }`}
                  onClick={() => !isEditing && setActiveThreadId(t.id)}
                >
                  {isEditing ? (
                    <form
                      style={{ display: "flex", alignItems: "center", gap: 4, flex: 1 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        commitRename(t.id);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        autoFocus
                        className="input-field"
                        style={{ padding: "4px 7px", fontSize: 12 }}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                      />
                      <button type="submit" className="cgpt-micro-btn" title="Save name">
                        <Check size={13} color="#10b981" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <span
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          {isBranch ? (
                            <GitBranch size={13} color="#818cf8" style={{ flexShrink: 0 }} />
                          ) : (
                            <MessageSquare size={13} style={{ flexShrink: 0, opacity: 0.65 }} />
                          )}
                          <span
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              flex: 1,
                            }}
                            title={t.title}
                          >
                            {t.title}
                          </span>
                          {(t.message_count ?? 0) > 0 && (
                            <span style={{ fontSize: 10, color: "#71717a", flexShrink: 0 }}>
                              {t.message_count}
                            </span>
                          )}
                        </span>
                        {t.last_message_preview && (
                          <span
                            style={{
                              fontSize: 11,
                              color: "#71717a",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              paddingLeft: 19,
                            }}
                          >
                            {t.last_message_preview}
                          </span>
                        )}
                      </span>

                      <span className="cgpt-thread-actions">
                        <button
                          type="button"
                          className="cgpt-micro-btn"
                          title="Rename chat"
                          onClick={(e) => startRename(t, e)}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="cgpt-micro-btn"
                          title="Branch from this chat"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCreateBranch(t.id, null, `Branch: ${t.title.slice(0, 34)}`);
                          }}
                        >
                          <GitBranch size={12} />
                        </button>
                        <button
                          type="button"
                          className="cgpt-micro-btn"
                          title="Delete chat"
                          onClick={(e) => handleDeleteThread(t.id, e)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </span>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div
            style={{
              paddingTop: 10,
              borderTop: "1px solid var(--border-subtle)",
              fontSize: 11,
              color: "var(--text-muted)",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            {isPersonal ? (
              <>
                <Lock size={13} color="#7c3aed" />
                <span>Private · Branches stay private</span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} color="#10b981" />
                <span>Grounded in COE Hub</span>
              </>
            )}
          </div>
        </aside>
      )}

      {/* Main Centered Conversation Canvas */}
      <div className="cgpt-main">
        {/* Top Bar: Sidebar Toggle + Inline Editable Chat Name + Parent Branch Link + Quick Branch Button */}
        <div className="cgpt-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: "5px 7px" }}
              onClick={() => setShowSidebar((v) => !v)}
              title={showSidebar ? "Hide chat history" : "Show all chats"}
            >
              <PanelLeft size={16} />
            </button>
            {compact && threads.length > 1 && (
              <select
                className="input-field"
                style={{ width: "auto", maxWidth: 200, padding: "4px 8px", fontSize: 12 }}
                value={activeThreadId || ""}
                onChange={(e) => setActiveThreadId(e.target.value)}
              >
                {orderedThreads.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.parent_thread_id ? `↳ ${t.title}` : t.title}
                  </option>
                ))}
              </select>
            )}

            {activeThread && renamingId === activeThread.id ? (
              <form
                style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  commitRename(activeThread.id);
                }}
              >
                <input
                  autoFocus
                  className="input-field"
                  style={{ width: 220, padding: "4px 8px", fontSize: 13 }}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                />
                <button type="submit" className="btn btn-primary" style={{ padding: "4px 8px", fontSize: 11 }}>
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: "4px 8px", fontWeight: 700, fontSize: 14, color: "var(--text-primary)" }}
                onClick={() => activeThread && startRename(activeThread)}
                title="Click to rename this chat"
              >
                {activeThread?.parent_thread_id && <GitBranch size={14} color="#4f46e5" />}
                <span>{activeThread?.title || "MOiE Chat"}</span>
                <Pencil size={12} color="#94a3b8" />
              </button>
            )}

            {activeThread?.parent_thread_id && (
              <button
                type="button"
                className="badge badge-indigo"
                style={{ border: "none", cursor: "pointer" }}
                onClick={() => setActiveThreadId(activeThread.parent_thread_id)}
                title="Jump back to parent chat"
              >
                <GitBranch size={11} /> From: {activeThread.parent_thread_title || "Parent chat"}
              </button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {activeThread && messages.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => openBranchPrompt("__whole_thread__", activeThread.title)}
                title="Branch this conversation into a new chat"
              >
                <GitBranch size={13} /> Branch chat
              </button>
            )}
            {compact && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => handleCreateThread("")}
              >
                <SquarePen size={13} /> New
              </button>
            )}
            {isPersonal ? (
              <span className="status-chip private" style={{ padding: "4px 10px", fontSize: 11 }}>
                <Lock size={11} /> Private
              </span>
            ) : (
              <span className="badge badge-green">
                <ShieldCheck size={11} /> Career Only
              </span>
            )}
          </div>
        </div>

        {/* Whole-Thread Branch Name Bar (when triggered from topbar) */}
        {branchingMsgId === "__whole_thread__" && activeThread && (
          <div style={{ padding: "8px 20px", background: "#14141d", borderBottom: "1px solid var(--border-subtle)" }}>
            <form
              style={{ maxWidth: 760, margin: "0 auto", display: "flex", alignItems: "center", gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateBranch(activeThread.id, null, branchDraftName);
              }}
            >
              <GitBranch size={15} color="#4f46e5" />
              <input
                autoFocus
                className="input-field"
                style={{ padding: "6px 10px", fontSize: 13 }}
                placeholder="Name for this new branch..."
                value={branchDraftName}
                onChange={(e) => setBranchDraftName(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" style={{ padding: "6px 12px" }} disabled={branchingBusy}>
                {branchingBusy ? "Branching..." : "Create Branch"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: "6px 8px" }}
                onClick={() => setBranchingMsgId(null)}
              >
                <X size={14} />
              </button>
            </form>
          </div>
        )}

        {/* Scrollable Message Thread */}
        <div className="cgpt-scroll">
          <div className="cgpt-column">
            {error && (
              <div style={{ background: "rgba(244,63,94,0.16)", color: "#fda4af", padding: "10px 14px", borderRadius: 12, fontSize: 13 }}>
                {error}
              </div>
            )}
            {actionToast && (
              <div style={{ background: "rgba(16,185,129,0.16)", color: "#6ee7b7", padding: "9px 14px", borderRadius: 12, fontSize: 13, fontWeight: 600 }}>
                {actionToast}
              </div>
            )}

            {messages.length === 0 && !sending ? (
              <div className="cgpt-empty">
                <div className={`cgpt-emblem ${isPersonal ? "personal" : ""}`}>
                  {isPersonal ? <Lock size={24} /> : <Sparkles size={24} />}
                </div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: "-0.025em" }}>
                  {heading}
                </h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-muted)", maxWidth: 490 }}>
                  {isPersonal
                    ? "Private coaching for your self-study goals, daily habits, and reflections. Name chats or branch from any message anytime."
                    : isLeadQuery
                    ? "Ask concise questions grounded strictly in work telemetry, weekly career digests, and iTransform progress."
                    : "Work-aware guidance grounded in live COE Hub tasks, DSRs, skill gaps, and iTransform courses. Branch from any reply to explore ideas."}
                </p>

                <div className="cgpt-prompt-grid">
                  {cards.map((c) => {
                    const Icon = c.icon;
                    return (
                      <button
                        key={c.title}
                        type="button"
                        className="cgpt-prompt-card"
                        onClick={() => sendText(c.text)}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 700, fontSize: 13, color: "var(--text-primary)" }}>
                          <Icon size={15} color={isPersonal ? "#7c3aed" : "#4f46e5"} />
                          <span>{c.title}</span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 }}>
                          {c.text}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {messages.map((m) =>
                  m.sender === "user" ? (
                    <div key={m.id} className="cgpt-user-row">
                      <div className="cgpt-user-bubble">{m.content}</div>
                    </div>
                  ) : (
                    <div key={m.id} className="cgpt-assistant-row">
                      <div className={`cgpt-avatar ${isPersonal ? "personal" : ""}`}>
                        <Sparkles size={15} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <FormattedMarkdown content={m.content} />
                        {m.created_items?.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                            {m.created_items.map((item, idx) => (
                              <span key={idx} className="badge badge-green">
                                <Check size={11} /> Saved {item.entity.replace(/_/g, " ")}: {item.title}
                              </span>
                            ))}
                          </div>
                        )}
                        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ padding: "4px 8px", fontSize: 11.5 }}
                            onClick={() => handleCopy(m.id, m.content)}
                          >
                            {copiedId === m.id ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
                            <span>{copiedId === m.id ? "Copied" : "Copy"}</span>
                          </button>

                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ padding: "4px 8px", fontSize: 11.5 }}
                            onClick={() => openBranchPrompt(m.id, activeThread?.title)}
                            title="Fork a new chat starting from this reply"
                          >
                            <GitBranch size={13} color="#4f46e5" />
                            <span>Branch in new chat</span>
                          </button>

                          {(m.suggested_actions || []).map((act, idx) => {
                            const actKey = `${m.id}-${idx}`;
                            const done = Boolean(executedActions[actKey]);
                            return (
                              <button
                                key={idx}
                                type="button"
                                className={done ? "badge badge-green" : "btn btn-secondary"}
                                style={{
                                  padding: "4px 11px",
                                  fontSize: 11.5,
                                  borderRadius: 999,
                                  border: done ? "1px solid rgba(16,185,129,0.4)" : undefined,
                                }}
                                disabled={done}
                                onClick={() => handleRunAction(act, actKey)}
                              >
                                {done ? (
                                  <>
                                    <Check size={11} /> Saved to Dashboard
                                  </>
                                ) : (
                                  <>
                                    <Sparkles size={11} color="#818cf8" /> {act.label}
                                  </>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Inline Branch-From-Message Popover */}
                        {branchingMsgId === m.id && activeThread && (
                          <form
                            className="cgpt-branch-popover"
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleCreateBranch(activeThread.id, m.id, branchDraftName);
                            }}
                          >
                            <GitBranch size={14} color="#4f46e5" />
                            <input
                              autoFocus
                              className="input-field"
                              style={{ flex: 1, minWidth: 180, padding: "5px 9px", fontSize: 12.5 }}
                              placeholder="Name your branched chat..."
                              value={branchDraftName}
                              onChange={(e) => setBranchDraftName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setBranchingMsgId(null);
                              }}
                            />
                            <button
                              type="submit"
                              className="btn btn-primary"
                              style={{ padding: "5px 11px", fontSize: 12 }}
                              disabled={branchingBusy}
                            >
                              {branchingBusy ? "Branching..." : "Create Branch"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ padding: 4 }}
                              onClick={() => setBranchingMsgId(null)}
                            >
                              <X size={14} />
                            </button>
                          </form>
                        )}
                      </div>
                    </div>
                  )
                )}

                {sending && (
                  <div className="cgpt-assistant-row">
                    <div className={`cgpt-avatar ${isPersonal ? "personal" : ""}`}>
                      <Sparkles size={15} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {streamingText ? (
                        <FormattedMarkdown content={streamingText} />
                      ) : (
                        <div className="typing-dots" aria-label="MOiE is thinking">
                          <span />
                          <span />
                          <span />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={endRef} />
          </div>
        </div>

        {/* Floating ChatGPT Pill Composer */}
        <div className="cgpt-composer-wrap">
          <div className="cgpt-composer">
            <textarea
              rows={1}
              className="cgpt-textarea"
              placeholder={
                isPersonal
                  ? "Message MOiE Personal Coach..."
                  : isLeadQuery
                  ? `Ask MOiE anything about ${subjectName || "this teammate"}'s career progress...`
                  : "Message MOiE Career Mentor..."
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending}
            />
            <div className="cgpt-composer-bar">
              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                {isPersonal
                  ? "Private session · Enter to send"
                  : "Grounded in COE Hub & iTransform · Enter to send"}
              </span>
              <button
                type="button"
                className="cgpt-send-btn"
                onClick={() => sendText(input)}
                disabled={sending || !input.trim()}
                aria-label="Send message"
              >
                <ArrowUp size={17} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
