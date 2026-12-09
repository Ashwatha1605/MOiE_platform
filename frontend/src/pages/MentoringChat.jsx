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
  Rocket,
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
import AICore from "../ui/AICore";

const PROMPT_CARDS = {
  career: [
    { icon: Target, title: "Plan this week's focus", text: "What should I focus on this week based on my COE Hub tasks?" },
    { icon: Zap, title: "Close my top skill gap", text: "How can I close my top skill gap faster with my current sprint work?" },
    { icon: Compass, title: "Unblock & sharpen QA craft", text: "Summarize my recent blockers and suggest a focused 30-min drill." },
    { icon: BookOpen, title: "Next iTransform step", text: "Which iTransform course or lab should I tackle next and why?" },
  ],
  personal: [
    { icon: Sparkles, title: "Build a skincare routine", text: "I want to build a skincare routine — suggest courses, products, goals, and daily tasks." },
    { icon: Zap, title: "Develop my gaming skill", text: "I want to develop my competitive gaming skill — recommend courses, gear, goals, and practice tasks." },
    { icon: Target, title: "Healthy food & fitness routine", text: "Help me build a healthy eating and daily fitness routine with concrete tasks." },
    { icon: BookOpen, title: "Learn a new skill", text: "I want to learn a new personal skill in 30 days — give me courses, tools, milestones, and daily tasks." },
  ],
  lead_team_query: [
    { icon: Sparkles, title: "Weekly accomplishments", text: "What did this teammate accomplish in the last 14 days?" },
    { icon: Compass, title: "Check blockers & risks", text: "Where is this teammate blocked or needing targeted coaching?" },
    { icon: Target, title: "Next stretch allocation", text: "Suggest the best next stretch task to accelerate their growth." },
    { icon: BookOpen, title: "Upskilling recommendation", text: "Recommend an iTransform course matched to their current skill gaps." },
  ],
};

/* ── Markdown (structured responses) ───────────────────────────────────── */

function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={idx}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={idx}>{part.slice(1, -1)}</code>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={idx}>{part.slice(1, -1)}</em>;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (link) {
      return (
        <a key={idx} href={link[2]} target="_blank" rel="noopener noreferrer">
          {link[1]}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function parseBlocks(content) {
  const lines = String(content || "").split("\n");
  const blocks = [];
  let list = null; // { type: "ul" | "ol", items: [] }
  let code = null; // { lang, lines: [] }

  const flushList = () => {
    if (list) {
      blocks.push(list);
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();

    if (code) {
      if (line.startsWith("```")) {
        blocks.push({ type: "code", lang: code.lang, text: code.lines.join("\n") });
        code = null;
      } else {
        code.lines.push(raw);
      }
      continue;
    }
    if (line.startsWith("```")) {
      flushList();
      code = { lang: line.slice(3).trim(), lines: [] };
      continue;
    }
    if (!line) {
      flushList();
      continue;
    }
    if (/^#{1,3}\s+/.test(line)) {
      flushList();
      blocks.push({ type: "h", text: line.replace(/^#{1,3}\s+/, "") });
    } else if (/^[-•*]\s+/.test(line)) {
      if (!list || list.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(line.replace(/^[-•*]\s+/, ""));
    } else if (/^\d+[.)]\s+/.test(line)) {
      if (!list || list.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(line.replace(/^\d+[.)]\s+/, ""));
    } else if (line.startsWith("> ")) {
      flushList();
      blocks.push({ type: "quote", text: line.slice(2) });
    } else if (/^(-{3,}|\*{3,})$/.test(line)) {
      flushList();
      blocks.push({ type: "hr" });
    } else {
      flushList();
      blocks.push({ type: "p", text: line });
    }
  }
  flushList();
  if (code) blocks.push({ type: "code", lang: code.lang, text: code.lines.join("\n") }); // unterminated fence while streaming
  return blocks;
}

function FormattedMarkdown({ content, streaming }) {
  const blocks = useMemo(() => parseBlocks(content), [content]);
  return (
    <div className="md">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "ul":
            return (
              <ul key={i}>
                {b.items.map((item, j) => (
                  <li key={j}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i}>
                {b.items.map((item, j) => (
                  <li key={j}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          case "h":
            return <h4 key={i}>{renderInline(b.text)}</h4>;
          case "quote":
            return <blockquote key={i}>{renderInline(b.text)}</blockquote>;
          case "hr":
            return <hr key={i} />;
          case "code":
            return (
              <pre key={i}>
                {b.lang && <span className="lang">{b.lang}</span>}
                <code>{b.text}</code>
              </pre>
            );
          default:
            return <p key={i}>{renderInline(b.text)}</p>;
        }
      })}
      {streaming && <span className="caret" aria-hidden="true" />}
    </div>
  );
}

/* ── Chat ──────────────────────────────────────────────────────────────── */

export default function MentoringChat({
  scope = "career",
  subjectUserId = null,
  subjectName = "",
  coeProjectId = null,
  compact = false,
  onActionExecuted,
  seedPrompt = null, // { text, nonce } handed over from another page
  onSeedConsumed,
  context = null, // optional real-data summary for the context rail
}) {
  const [threads, setThreads] = useState([]);
  const [activeThreadId, setActiveThreadId] = useState(null);
  const [activeMeta, setActiveMeta] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messagesLoadedFor, setMessagesLoadedFor] = useState(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [error, setError] = useState("");
  const [actionToast, setActionToast] = useState("");
  const [showSidebar, setShowSidebar] = useState(!compact && (typeof window === "undefined" || window.innerWidth > 860));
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
  const taRef = useRef(null);
  const skipLoadRef = useRef(null);
  const seedDoneRef = useRef(null);

  const isPersonal = scope === "personal";
  const isLeadQuery = scope === "lead_team_query";
  const coreState = sending ? (streamingText ? "responding" : "thinking") : "idle";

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
          title: isLeadQuery ? `Ask MOiE: ${subjectName || "Teammate"}` : isPersonal ? "New Private Chat" : "New Career Chat",
        });
        skipLoadRef.current = created.id; // brand-new thread has nothing to fetch
        setThreads([created]);
        setActiveThreadId(created.id);
      }
    } catch (err) {
      setError(err.message || "Unable to open mentoring chat");
    }
  };

  useEffect(() => {
    loadThreads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, subjectUserId]);

  useEffect(() => {
    if (!activeThreadId) return;
    setBranchingMsgId(null);
    if (skipLoadRef.current === activeThreadId) {
      skipLoadRef.current = null;
      setMessages([]);
      setMessagesLoadedFor(activeThreadId);
      return;
    }
    let cancelled = false;
    api
      .listMessages(activeThreadId)
      .then((res) => {
        if (cancelled) return;
        setActiveMeta(res.thread || null);
        setMessages(res.messages || []);
        setMessagesLoadedFor(activeThreadId);
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [activeThreadId]);

  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    endRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, [messages, sending, streamingText]);

  // Organise threads so child branches appear nested directly under their parent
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
      for (const k of childrenMap.get(node.id) || []) walk(k, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    const q = chatSearch.trim().toLowerCase();
    if (!q) return flat;
    return flat.filter((t) => (t.title || "").toLowerCase().includes(q) || (t.last_message_preview || "").toLowerCase().includes(q));
  }, [threads, chatSearch]);

  const activeThread = useMemo(
    () => activeMeta || threads.find((t) => t.id === activeThreadId) || null,
    [activeMeta, threads, activeThreadId]
  );

  // On narrow screens the session list is a drawer: close it once a session is chosen.
  const pickThread = (id) => {
    setActiveThreadId(id);
    if (typeof window !== "undefined" && window.innerWidth <= 860) setShowSidebar(false);
  };

  const showToast = (msg) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(""), 3200);
  };

  const sendText = async (text, threadId = activeThreadId) => {
    const clean = text.trim();
    if (!clean || !threadId || sending) return;
    setSending(true);
    setStreamingText("");
    setError("");
    setInput("");
    if (taRef.current) taRef.current.style.height = "auto";

    const tempUserId = `temp-${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempUserId, sender: "user", content: clean, created_at: new Date().toISOString() }]);

    try {
      await api.streamMessage(threadId, clean, {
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
          // Refresh the full chat list so message counts & previews stay in sync
          api
            .listThreads(scope, subjectUserId)
            .then((fresh) => setThreads(fresh || []))
            .catch(() => {});
          if (assistantMsg?.created_items?.length > 0) {
            const labels = assistantMsg.created_items
              .map((x) => (x.assigned_tasks_count > 0 ? `${x.title} (+${x.assigned_tasks_count} tasks)` : x.title))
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
      customTitle.trim() || (isPersonal ? "New Private Chat" : isLeadQuery ? `Ask MOiE: ${subjectName}` : "New Career Chat");
    const created = await api.createThread({
      scope,
      subject_user_id: subjectUserId || undefined,
      coe_project_id: coeProjectId || undefined,
      title,
    });
    skipLoadRef.current = created.id;
    setThreads((prev) => [created, ...prev]);
    setActiveThreadId(created.id);
    setActiveMeta(created);
    setMessages([]);
    setCreatingNamed(false);
    setNewChatName("");
    return created;
  };

  // Seed prompt: another page asked MOiE something. Use an empty thread if there is one, otherwise open a fresh one.
  useEffect(() => {
    if (!seedPrompt || !activeThreadId || messagesLoadedFor !== activeThreadId || sending) return;
    if (seedDoneRef.current === seedPrompt.nonce) return;
    seedDoneRef.current = seedPrompt.nonce;
    (async () => {
      try {
        let target = activeThreadId;
        if (messages.length > 0) {
          const created = await handleCreateThread("");
          target = created.id;
        }
        if (onSeedConsumed) onSeedConsumed();
        await sendText(seedPrompt.text, target);
      } catch (err) {
        setError(err.message || "Could not start the conversation");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedPrompt, activeThreadId, messagesLoadedFor, sending]);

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
      if (activeThreadId === threadId) setActiveMeta((prev) => (prev ? { ...prev, title: updated.title } : updated));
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
        if (remaining.length > 0) setActiveThreadId(remaining[0].id);
        else await handleCreateThread("");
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
        from_message_id: fromMessageId && fromMessageId !== "__whole_thread__" ? fromMessageId : undefined,
      };
      const res = await api.branchThread(sourceThreadId, payload);
      const newThread = res.thread;
      skipLoadRef.current = newThread.id; // messages arrive with the branch response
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
      // clipboard unavailable — ignore
    }
  };

  const handleRunAction = async (act, key) => {
    try {
      const res = await api.executeChatAction(act.action, act.payload || {});
      if (key) setExecutedActions((prev) => ({ ...prev, [key]: true }));
      const extra = res.assigned_tasks_count > 0 ? ` (+${res.assigned_tasks_count} starter tasks assigned)` : "";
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

  const growTextarea = (el) => {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const cards = PROMPT_CARDS[scope] || PROMPT_CARDS.career;
  const heading = isPersonal
    ? "What’s on your mind?"
    : isLeadQuery
    ? `Ask MOiE about ${subjectName || "your teammate"}`
    : "How can I accelerate your QA career today?";

  const statusLabel =
    coreState === "thinking" ? "Analysing your context…" : coreState === "responding" ? "Responding…" : "Idle · ready";

  const savedItems = useMemo(
    () => messages.flatMap((m) => m.created_items || []),
    [messages]
  );

  const tone = isPersonal ? "violet" : isLeadQuery ? "emerald" : "cyan";

  return (
    <div className={`mentor ${compact ? "is-compact" : ""} ${showSidebar ? "has-sessions" : ""}`} data-tone={tone}>
      {/* ── Sessions ──────────────────────────────────────────────── */}
      {showSidebar && (
        <aside className="mentor-sessions" aria-label="Conversations">
          {creatingNamed ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateThread(newChatName);
              }}
              className="row"
              style={{ gap: 5 }}
            >
              <input
                autoFocus
                className="input-field"
                style={{ minHeight: 34, padding: "6px 9px", fontSize: 12.5 }}
                placeholder="Name your new session…"
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setCreatingNamed(false);
                    setNewChatName("");
                  }
                }}
              />
              <button type="submit" className="btn btn-primary btn-icon btn-sm" title="Create" aria-label="Create session">
                <Check size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                aria-label="Cancel"
                onClick={() => {
                  setCreatingNamed(false);
                  setNewChatName("");
                }}
              >
                <X size={14} />
              </button>
            </form>
          ) : (
            <button type="button" className="btn btn-secondary btn-block" style={{ justifyContent: "space-between" }} onClick={() => setCreatingNamed(true)}>
              <span className="row" style={{ gap: 8 }}>
                <Sparkles size={15} color="var(--tone)" /> New session
              </span>
              <SquarePen size={15} />
            </button>
          )}

          <div className="row-between" style={{ padding: "2px 4px 0" }}>
            <span className="t-label">Sessions · {threads.length}</span>
          </div>

          <div style={{ position: "relative" }}>
            <Search size={13} color="var(--ink-3)" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} />
            <input
              className="input-field"
              style={{ minHeight: 32, padding: "6px 10px 6px 31px", fontSize: 12 }}
              placeholder="Search sessions…"
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
              aria-label="Search sessions"
            />
          </div>

          <div className="session-list">
            {orderedThreads.map((t) => {
              const isBranch = Boolean(t.parent_thread_id);
              const isEditing = renamingId === t.id;
              return (
                <div
                  key={t.id}
                  className={`session ${t.id === activeThreadId ? "active" : ""} ${isBranch ? "is-branch" : ""}`}
                  onClick={() => !isEditing && pickThread(t.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (!isEditing && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      pickThread(t.id);
                    }
                  }}
                  aria-current={t.id === activeThreadId ? "true" : undefined}
                >
                  {isEditing ? (
                    <form
                      className="row grow"
                      style={{ gap: 4 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        commitRename(t.id);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        autoFocus
                        className="input-field"
                        style={{ minHeight: 28, padding: "3px 7px", fontSize: 12 }}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                      />
                      <button type="submit" className="mini-btn" title="Save name" aria-label="Save name">
                        <Check size={13} color="var(--emerald-400)" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="grow" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span className="row" style={{ gap: 6 }}>
                          {isBranch ? <GitBranch size={13} color="var(--violet-400)" style={{ flex: "none" }} /> : <MessageSquare size={13} style={{ flex: "none", opacity: 0.6 }} />}
                          <span className="s-name" title={t.title}>{t.title}</span>
                          {(t.message_count ?? 0) > 0 && <span className="s-count">{t.message_count}</span>}
                        </span>
                        {t.last_message_preview && <span className="s-prev">{t.last_message_preview}</span>}
                      </span>
                      <span className="session-actions">
                        <button type="button" className="mini-btn" title="Rename" aria-label="Rename session" onClick={(e) => startRename(t, e)}>
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          title="Branch from this session"
                          aria-label="Branch session"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCreateBranch(t.id, null, `Branch: ${t.title.slice(0, 34)}`);
                          }}
                        >
                          <GitBranch size={12} />
                        </button>
                        <button type="button" className="mini-btn" title="Delete" aria-label="Delete session" onClick={(e) => handleDeleteThread(t.id, e)}>
                          <Trash2 size={12} />
                        </button>
                      </span>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="session-foot">
            {isPersonal ? (
              <>
                <Lock size={13} color="var(--violet-400)" />
                <span>Private · branches stay private</span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} color="var(--emerald-400)" />
                <span>Grounded in COE Hub</span>
              </>
            )}
          </div>
        </aside>
      )}

      {/* ── Conversation ─────────────────────────────────────────── */}
      <div className="mentor-main">
        <div className="mentor-top">
          <div className="row" style={{ gap: 8, minWidth: 0, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setShowSidebar((v) => !v)}
              title={showSidebar ? "Hide sessions" : "Show sessions"}
              aria-label={showSidebar ? "Hide sessions" : "Show sessions"}
              aria-pressed={showSidebar}
            >
              <PanelLeft size={16} />
            </button>
            {compact && threads.length > 1 && (
              <select
                className="input-field"
                style={{ width: "auto", maxWidth: 200, minHeight: 30, padding: "3px 28px 3px 8px", fontSize: 12 }}
                value={activeThreadId || ""}
                onChange={(e) => setActiveThreadId(e.target.value)}
                aria-label="Session"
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
                className="row"
                style={{ gap: 5 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  commitRename(activeThread.id);
                }}
              >
                <input
                  autoFocus
                  className="input-field"
                  style={{ width: 220, minHeight: 30, padding: "4px 8px", fontSize: 13 }}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                />
                <button type="submit" className="btn btn-primary btn-sm">Save</button>
              </form>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ fontWeight: 600, fontSize: 14, maxWidth: 320 }}
                onClick={() => activeThread && startRename(activeThread)}
                title="Click to rename this session"
              >
                {activeThread?.parent_thread_id && <GitBranch size={14} color="var(--violet-400)" />}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{activeThread?.title || "MOiE session"}</span>
                <Pencil size={12} style={{ opacity: 0.55, flex: "none" }} />
              </button>
            )}

            {activeThread?.parent_thread_id && (
              <button type="button" className="tag" data-tone="violet" style={{ cursor: "pointer" }} onClick={() => setActiveThreadId(activeThread.parent_thread_id)} title="Jump back to parent session">
                <GitBranch size={11} /> From: {activeThread.parent_thread_title || "Parent"}
              </button>
            )}
          </div>

          <div className="row" style={{ gap: 8 }}>
            <span className="core-pill" data-state={coreState} aria-live="polite">
              <AICore size={26} state={coreState} />
              <span>{statusLabel}</span>
            </span>
            {activeThread && messages.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openBranchPrompt("__whole_thread__", activeThread.title)} title="Branch this conversation into a new session">
                <GitBranch size={13} /> Branch
              </button>
            )}
            {compact && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleCreateThread("")}>
                <SquarePen size={13} /> New
              </button>
            )}
            {isPersonal ? (
              <span className="status-chip private"><Lock size={11} /> Private</span>
            ) : (
              <span className="tag" data-tone="emerald"><ShieldCheck size={11} /> Career only</span>
            )}
          </div>
        </div>

        {/* Whole-thread branch bar */}
        {branchingMsgId === "__whole_thread__" && activeThread && (
          <div className="branch-bar">
            <form
              className="row"
              style={{ gap: 8, maxWidth: 780, margin: "0 auto", width: "100%" }}
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateBranch(activeThread.id, null, branchDraftName);
              }}
            >
              <GitBranch size={15} color="var(--violet-400)" />
              <input autoFocus className="input-field" style={{ minHeight: 32, padding: "5px 10px", fontSize: 13 }} placeholder="Name for this new branch…" value={branchDraftName} onChange={(e) => setBranchDraftName(e.target.value)} />
              <button type="submit" className="btn btn-primary btn-sm" disabled={branchingBusy}>
                {branchingBusy ? "Branching…" : "Create branch"}
              </button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Cancel" onClick={() => setBranchingMsgId(null)}>
                <X size={14} />
              </button>
            </form>
          </div>
        )}

        {/* Scrollable thread */}
        <div className="mentor-scroll">
          <div className="mentor-column">
            {error && <div className="notice is-error" role="alert">{error}</div>}
            {actionToast && <div className="notice" role="status">{actionToast}</div>}

            {messages.length === 0 && !sending ? (
              <div className="mentor-empty">
                <AICore size={compact ? 108 : 168} state="idle" />
                <div className="stack-sm" style={{ gap: 8, alignItems: "center" }}>
                  <span className="eyebrow">{isPersonal ? "Private coaching" : isLeadQuery ? "Scoped team query" : "Work-aware coaching"}</span>
                  <h2 className="mentor-heading">{heading}</h2>
                  <p className="t-body" style={{ maxWidth: 520, textAlign: "center" }}>
                    {isPersonal
                      ? "Brainstorm goals, break them into objectives, and reflect on your week. Name sessions or branch from any reply."
                      : isLeadQuery
                      ? "Ask concise questions grounded strictly in work telemetry, weekly career digests, and iTransform progress."
                      : "Guidance grounded in live COE Hub tasks, DSRs, skill gaps and iTransform courses. Branch from any reply to explore ideas."}
                  </p>
                </div>
                <div className="prompt-grid">
                  {cards.map((c) => {
                    const Icon = c.icon;
                    return (
                      <button key={c.title} type="button" className="prompt-card" onClick={() => sendText(c.text)}>
                        <span className="p-ico"><Icon size={15} /></span>
                        <span className="p-title">{c.title}</span>
                        <span className="p-text">{c.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {messages.map((m) =>
                  m.sender === "user" ? (
                    <div key={m.id} className="msg msg-user">
                      <div className="msg-who t-label">You</div>
                      <div className="bubble">{m.content}</div>
                    </div>
                  ) : (
                    <div key={m.id} className="msg msg-ai">
                      <div className="msg-avatar"><AICore size={34} state="idle" /></div>
                      <div className="grow">
                        <div className="msg-who t-label" style={{ color: "var(--tone)" }}>MOiE</div>
                        <FormattedMarkdown content={m.content} />

                        {m.created_items?.length > 0 && (
                          <div className="row-wrap" style={{ marginTop: 8 }}>
                            {m.created_items.map((item, idx) => (
                              <span key={idx} className="tag" data-tone="emerald">
                                <Check size={11} /> Saved {item.entity.replace(/_/g, " ")}: {item.title}
                              </span>
                            ))}
                          </div>
                        )}

                        {(m.suggested_actions || []).length > 0 && (
                          <div className="action-cards">
                            {(m.suggested_actions || []).map((act, idx) => {
                              const actKey = `${m.id}-${idx}`;
                              const done = Boolean(executedActions[actKey]);
                              return (
                                <button key={idx} type="button" className={`action-card ${done ? "is-done" : ""}`} disabled={done} onClick={() => handleRunAction(act, actKey)}>
                                  <span className="a-ico">{done ? <Check size={15} /> : <Rocket size={15} />}</span>
                                  <span className="grow" style={{ textAlign: "left" }}>
                                    <span className="a-label">{act.label}</span>
                                    <span className="a-sub">{done ? "Saved to your dashboard" : "Deploy to dashboard"}</span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="msg-tools">
                          <button type="button" className="btn btn-ghost btn-xs" onClick={() => handleCopy(m.id, m.content)}>
                            {copiedId === m.id ? <Check size={12} color="var(--emerald-400)" /> : <Copy size={12} />}
                            {copiedId === m.id ? "Copied" : "Copy"}
                          </button>
                          <button type="button" className="btn btn-ghost btn-xs" onClick={() => openBranchPrompt(m.id, activeThread?.title)} title="Fork a new session starting from this reply">
                            <GitBranch size={12} /> Branch from here
                          </button>
                        </div>

                        {branchingMsgId === m.id && activeThread && (
                          <form
                            className="branch-pop"
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleCreateBranch(activeThread.id, m.id, branchDraftName);
                            }}
                          >
                            <GitBranch size={14} color="var(--violet-400)" />
                            <input
                              autoFocus
                              className="input-field"
                              style={{ flex: 1, minWidth: 180, minHeight: 30, padding: "4px 9px", fontSize: 12.5 }}
                              placeholder="Name your branched session…"
                              value={branchDraftName}
                              onChange={(e) => setBranchDraftName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setBranchingMsgId(null);
                              }}
                            />
                            <button type="submit" className="btn btn-primary btn-sm" disabled={branchingBusy}>
                              {branchingBusy ? "Branching…" : "Create branch"}
                            </button>
                            <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Cancel" onClick={() => setBranchingMsgId(null)}>
                              <X size={14} />
                            </button>
                          </form>
                        )}
                      </div>
                    </div>
                  )
                )}

                {sending && (
                  <div className="msg msg-ai">
                    <div className="msg-avatar"><AICore size={34} state={streamingText ? "responding" : "thinking"} /></div>
                    <div className="grow">
                      <div className="msg-who t-label" style={{ color: "var(--tone)" }}>MOiE</div>
                      {streamingText ? (
                        <FormattedMarkdown content={streamingText} streaming />
                      ) : (
                        <div className="thinking" role="status" aria-label="MOiE is thinking">
                          <span className="bars"><i /><i /><i /><i /><i /></span>
                          <span>Analysing your context…</span>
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

        {/* Composer */}
        <div className="mentor-composer-wrap">
          {messages.length > 0 && !sending && (
            <div className="quick-chips" aria-label="Suggested prompts">
              {cards.slice(0, 3).map((c) => (
                <button key={c.title} type="button" className="pill" onClick={() => sendText(c.text)}>
                  <c.icon size={12} /> {c.title}
                </button>
              ))}
            </div>
          )}
          <div className="mentor-composer">
            <textarea
              ref={taRef}
              rows={1}
              className="composer-input"
              placeholder={
                isPersonal
                  ? "Message your MOiE personal coach…"
                  : isLeadQuery
                  ? `Ask MOiE anything about ${subjectName || "this teammate"}'s career progress…`
                  : "Message your MOiE career mentor…"
              }
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                growTextarea(e.target);
              }}
              onKeyDown={handleKeyDown}
              disabled={sending}
              aria-label="Message"
            />
            <div className="row-between" style={{ flexWrap: "nowrap" }}>
              <span className="t-small">
                {isPersonal ? "Private session" : "Grounded in COE Hub & iTransform"} · Enter to send · Shift+Enter for a new line
              </span>
              <button type="button" className="send-btn" onClick={() => sendText(input)} disabled={sending || !input.trim()} aria-label="Send message">
                <ArrowUp size={17} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Context rail ─────────────────────────────────────────── */}
      {!compact && (
        <aside className="mentor-context" aria-label="Session context">
          <div className="ctx-card">
            <div className="row" style={{ gap: 12 }}>
              <AICore size={54} state={coreState} />
              <div className="stack-sm" style={{ gap: 2 }}>
                <span className="eyebrow">MOiE core</span>
                <b style={{ fontSize: 13.5 }}>{statusLabel}</b>
              </div>
            </div>
          </div>

          {context && (
            <div className="ctx-card">
              <span className="t-label">Context MOiE can see</span>
              <div className="ctx-stats">
                <div><b className="t-metric">{context.missions}</b><span>missions</span></div>
                <div><b className="t-metric">{context.objectives}</b><span>open objectives</span></div>
                <div><b className="t-metric">{context.streak}d</b><span>streak</span></div>
              </div>
            </div>
          )}

          <div className="ctx-card">
            <span className="t-label">Try asking</span>
            <div className="stack-sm" style={{ gap: 6 }}>
              {cards.map((c) => (
                <button key={c.title} type="button" className="ctx-prompt" onClick={() => sendText(c.text)} disabled={sending}>
                  <c.icon size={13} /> {c.title}
                </button>
              ))}
            </div>
          </div>

          <div className="ctx-card">
            <span className="t-label">Saved from this session</span>
            {savedItems.length === 0 ? (
              <span className="t-small">Plans MOiE creates for you will be logged here.</span>
            ) : (
              <div className="stack-sm" style={{ gap: 6 }}>
                {savedItems.slice(-5).map((item, i) => (
                  <span key={i} className="tag" data-tone="emerald" style={{ whiteSpace: "normal" }}>
                    <Check size={11} style={{ flex: "none" }} /> {item.title}
                  </span>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
