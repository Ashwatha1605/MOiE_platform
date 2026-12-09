import React, { useState } from "react";
import { Award, CheckCircle2, ExternalLink, Sliders } from "lucide-react";
import { api } from "../api/client";

export default function ITransformCourseCard({ course, isLeadView = false, onUpdated }) {
  const [editing, setEditing] = useState(false);
  const [lessonsDone, setLessonsDone] = useState(course.lessons_completed || 0);
  const [certUrl, setCertUrl] = useState(course.certificate_url || "");
  const [busy, setBusy] = useState(false);

  const handleLaunch = async () => {
    setBusy(true);
    try {
      const res = await api.launchCourse(course.id);
      if (res?.launch_url) {
        window.open(res.launch_url, "_blank", "noopener,noreferrer");
      }
      if (onUpdated) onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProgress = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.updateCourseProgress(course.id, {
        lessons_completed: Number(lessonsDone),
        certificate_url: certUrl.trim() || undefined,
      });
      setEditing(false);
      if (onUpdated) onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    setBusy(true);
    try {
      await api.verifyCourseCompletion(course.id);
      if (onUpdated) onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const completed = course.status === "completed";

  return (
    <div
      style={{
        padding: "13px 15px",
        borderRadius: 13,
        border: completed ? "1px solid rgba(16,185,129,0.38)" : "1px solid var(--border-subtle)",
        background: completed ? "rgba(16,185,129,0.09)" : "#15151d",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>{course.title}</span>
            <span className="badge badge-slate" style={{ textTransform: "capitalize" }}>
              {course.course_type}
            </span>
            <span className="badge badge-indigo" style={{ textTransform: "capitalize" }}>
              {course.level}
            </span>
          </div>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 3 }}>
            {course.lessons_completed}/{course.total_lessons} lessons · {course.progress_pct}% complete
            {course.due_date ? ` · Due ${course.due_date}` : ""}
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
          {!isLeadView && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "6px 9px", fontSize: 11 }}
                onClick={() => setEditing((v) => !v)}
                title="Update lesson progress or certificate (fallback mode)"
              >
                <Sliders size={12} /> Progress
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: "6px 11px", fontSize: 12 }}
                onClick={handleLaunch}
                disabled={busy}
              >
                {completed ? "Review" : "Launch"} <ExternalLink size={12} />
              </button>
            </>
          )}
          {isLeadView && !completed && (
            <button
              type="button"
              className="btn btn-emerald"
              style={{ padding: "6px 10px", fontSize: 11 }}
              onClick={handleVerify}
              disabled={busy}
            >
              <CheckCircle2 size={12} /> Verify Done
            </button>
          )}
          {completed && (
            <span className="badge badge-green">
              <Award size={12} /> Completed
            </span>
          )}
        </div>
      </div>

      <div className="progress-bar-bg">
        <div className="progress-bar-fill" style={{ width: `${course.progress_pct}%` }} />
      </div>

      {editing && (
        <form
          onSubmit={handleSaveProgress}
          style={{
            background: "#1c1c26",
            padding: 10,
            borderRadius: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <label style={{ fontSize: 12, fontWeight: 600 }}>
            Lessons completed: {lessonsDone} / {course.total_lessons}
            <input
              type="range"
              min={0}
              max={course.total_lessons || 1}
              value={lessonsDone}
              onChange={(e) => setLessonsDone(Number(e.target.value))}
              style={{ width: "100%" }}
            />
          </label>
          <input
            className="input-field"
            style={{ padding: "6px 10px", fontSize: 12 }}
            placeholder="Optional certificate URL..."
            value={certUrl}
            onChange={(e) => setCertUrl(e.target.value)}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
            <button type="button" className="btn btn-secondary" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" style={{ padding: "5px 10px", fontSize: 12 }} disabled={busy}>
              Save Progress
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
