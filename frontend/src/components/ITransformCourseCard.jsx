import React, { useState } from "react";
import { Award, CheckCircle2, ExternalLink, Sliders } from "lucide-react";
import { api } from "../api/client";
import { Bar } from "../ui/Meters";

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
    <div className={`course-card ${completed ? "is-done" : ""}`} data-tone={completed ? "emerald" : "violet"}>
      <div className="course-top">
        <div className="stack-sm grow" style={{ gap: 6 }}>
          <b className="course-title">{course.title}</b>
          <div className="row-wrap" style={{ gap: 6 }}>
            <span className="tag" data-tone="slate" style={{ textTransform: "capitalize" }}>{course.course_type}</span>
            <span className="tag" data-tone="violet" style={{ textTransform: "capitalize" }}>{course.level}</span>
            {completed && (
              <span className="tag" data-tone="emerald"><Award size={11} /> Completed</span>
            )}
          </div>
          <span className="t-small">
            {course.lessons_completed}/{course.total_lessons} lessons · {course.progress_pct}% complete
            {course.due_date ? ` · Due ${course.due_date}` : ""}
          </span>
        </div>
      </div>

      <Bar value={course.progress_pct} tone={completed ? "emerald" : "violet"} thin label={`${course.title} progress`} />

      <div className="row-wrap" style={{ gap: 6 }}>
        {!isLeadView && (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing((v) => !v)} aria-expanded={editing} title="Update lesson progress or certificate (fallback mode)">
              <Sliders size={12} /> Progress
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleLaunch} disabled={busy}>
              {completed ? "Review" : "Launch"} <ExternalLink size={12} />
            </button>
          </>
        )}
        {isLeadView && !completed && (
          <button type="button" className="btn btn-emerald btn-sm" onClick={handleVerify} disabled={busy}>
            <CheckCircle2 size={12} /> Verify done
          </button>
        )}
      </div>

      {editing && (
        <form onSubmit={handleSaveProgress} className="composer-box">
          <label className="field-label">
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
          <input className="input-field compact" style={{ width: "100%" }} placeholder="Optional certificate URL…" value={certUrl} onChange={(e) => setCertUrl(e.target.value)} aria-label="Certificate URL" />
          <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Save progress</button>
          </div>
        </form>
      )}
    </div>
  );
}
