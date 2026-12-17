/**
 * API client talking to MOiE Platform Backend (:8001) and transparently bridging
 * COE Hub Auth, Telemetry & Shared Notification Bell (:8000 live or seeded fallback).
 */

const API_BASE = import.meta.env.VITE_MOIE_API_URL || "/api";
const TOKEN_KEY = "moie_access_token";

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    setStoredToken(null);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message = data?.detail || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  // Auth
  login: (email, password) =>
    request("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  getMe: () => request("/auth/me"),
  getDemoAccounts: () => request("/auth/demo-accounts"),
  health: () => request("/health"),

  // Shared Notification Bell
  listNotifications: () => request("/notifications"),
  unreadCount: () => request("/notifications/unread-count"),
  markNotificationsRead: (notification_ids = []) =>
    request("/notifications/read", { method: "POST", body: JSON.stringify({ notification_ids }) }),
  dismissNotification: (id) => request(`/notifications/${id}`, { method: "DELETE" }),
  clearNotifications: () => request("/notifications", { method: "DELETE" }),

  // Dashboards
  getDashboard: (scope = "career") => request(`/dashboard?scope=${scope}`),
  getLeadDashboard: () => request("/dashboard/lead"),
  togglePracticeTask: (taskId, is_completed) =>
    request(`/dashboard/practice-tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ is_completed }),
    }),
  updateCareerGoalProgress: (goalId, progress_pct) =>
    request(`/dashboard/career-goals/${goalId}`, {
      method: "PATCH",
      body: JSON.stringify({ progress_pct }),
    }),

  // Personal Space (Strictly Private)
  getPersonalOverview: () => request("/personal/overview"),
  createPersonalGoal: (payload) =>
    request("/personal/goals", { method: "POST", body: JSON.stringify(payload) }),
  generatePersonalGoalTasks: (goalId) =>
    request(`/personal/goals/${goalId}/generate-tasks`, { method: "POST" }),
  updatePersonalGoal: (id, payload) =>
    request(`/personal/goals/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  createPersonalTask: (payload) =>
    request("/personal/tasks", { method: "POST", body: JSON.stringify(payload) }),
  togglePersonalTask: (id, is_completed) =>
    request(`/personal/tasks/${id}`, { method: "PATCH", body: JSON.stringify({ is_completed }) }),
  deletePersonalTask: (id) => request(`/personal/tasks/${id}`, { method: "DELETE" }),
  createPersonalSkill: (payload) =>
    request("/personal/skills", { method: "POST", body: JSON.stringify(payload) }),
  updatePersonalSkill: (id, payload) =>
    request(`/personal/skills/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  // Lead / Manager Teams, Onboarding & 15-Day Feedback
  syncRoster: () => request("/onboarding/sync-roster", { method: "POST" }),
  assignProjectManager: (coeProjectId, payload) =>
    request(`/onboarding/projects/${coeProjectId}/assign-manager`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  run15DayCheck: () => request("/onboarding/run-15day-check", { method: "POST" }),
  getTeamsOverview: () => request("/teams/overview"),
  getTeammateProgress: (testerId, projectId) =>
    request(`/teams/${testerId}/progress${projectId ? `?coe_project_id=${projectId}` : ""}`),
  listTeammateAuditReports: (testerId, projectId) =>
    request(`/teams/${testerId}/audit-reports${projectId ? `?coe_project_id=${projectId}` : ""}`),
  generateTeammateAuditReport: (testerId, projectId, forceNewCycle = false) =>
    request(`/teams/${testerId}/audit-reports/generate${projectId ? `?coe_project_id=${projectId}` : ""}`, {
      method: "POST",
      body: JSON.stringify({ force_new_cycle: forceNewCycle }),
    }),
  getTeammateAuditReport: (testerId, reportId) =>
    request(`/teams/${testerId}/audit-reports/${reportId}`),
  fetchTeammateAuditDocumentHtml: async (testerId, reportId) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/teams/${testerId}/audit-reports/${reportId}/document`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Could not load printable audit document (${res.status})`);
    return res.text();
  },
  getOnboardingProfile: (testerId, projectId) =>
    request(`/onboarding/profile/${testerId}${projectId ? `?coe_project_id=${projectId}` : ""}`),
  submitOnboardingProfile: (testerId, payload) =>
    request(`/onboarding/profile/${testerId}`, { method: "POST", body: JSON.stringify(payload) }),
  get15DayFeedback: (testerId, projectId) =>
    request(`/onboarding/profile/${testerId}/feedback${projectId ? `?coe_project_id=${projectId}` : ""}`),
  submit15DayFeedback: (testerId, payload, projectId) =>
    request(`/onboarding/profile/${testerId}/feedback${projectId ? `?coe_project_id=${projectId}` : ""}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // AI Mentoring Chats (Personal | Career | Lead Team Query)
  listThreads: (scope, subjectUserId) => {
    const qs = new URLSearchParams({ scope });
    if (subjectUserId) qs.set("subject_user_id", subjectUserId);
    return request(`/chat/threads?${qs.toString()}`);
  },
  createThread: (payload) =>
    request("/chat/threads", { method: "POST", body: JSON.stringify(payload) }),
  renameThread: (threadId, title) =>
    request(`/chat/threads/${threadId}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  deleteThread: (threadId) =>
    request(`/chat/threads/${threadId}`, { method: "DELETE" }),
  branchThread: (threadId, payload = {}) =>
    request(`/chat/threads/${threadId}/branch`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listMessages: (threadId) => request(`/chat/threads/${threadId}/messages`),
  postMessage: (threadId, content) =>
    request(`/chat/threads/${threadId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
  streamMessage: async (threadId, content, callbacks = {}) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/chat/threads/${threadId}/messages/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) {
      let msg = `Stream failed (${res.status})`;
      try {
        const d = await res.json();
        if (d?.detail) msg = d.detail;
      } catch {}
      throw new Error(msg);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const line = part.trim();
        if (!line.startsWith("data:")) continue;
        try {
          const ev = JSON.parse(line.slice(5).trim());
          if (ev.type === "user_saved" && callbacks.onUserSaved) {
            callbacks.onUserSaved(ev.user_message);
          } else if (ev.type === "token" && callbacks.onToken) {
            callbacks.onToken(ev.token);
          } else if (ev.type === "done" && callbacks.onDone) {
            callbacks.onDone(ev);
          }
        } catch {
          // ignore partial SSE chunks
        }
      }
    }
  },
  executeChatAction: (action, payload) =>
    request("/chat/actions/execute", {
      method: "POST",
      body: JSON.stringify({ action, payload }),
    }),

  // iTransform
  listCatalog: () => request("/itransform/catalog"),
  launchCourse: (enrollmentId) =>
    request(`/itransform/enrollments/${enrollmentId}/launch`, { method: "POST" }),
  updateCourseProgress: (enrollmentId, payload) =>
    request(`/itransform/enrollments/${enrollmentId}/progress`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  verifyCourseCompletion: (enrollmentId) =>
    request(`/itransform/enrollments/${enrollmentId}/verify`, { method: "POST" }),
};
