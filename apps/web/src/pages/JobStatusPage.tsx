import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getJob, getJobVideoUrl } from "../api";
import type { Job } from "../api";

function formatBytes(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

export default function JobStatusPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = jobId;
    if (!id) return;
    let active = true;
    async function load(id: string) {
      try {
        const data = await getJob(id);
        if (active) { setJob(data); setError(""); }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load the walkthrough.");
      }
    }
    void load(id);
    const interval = window.setInterval(() => void load(id), 3000);
    return () => { active = false; window.clearInterval(interval); };
  }, [jobId]);

  return <div className="page">
    <Link to="/scan" className="back-link">Room capture</Link>
    <header className="title-block"><h1>Saved walkthrough</h1><p>Use this video as a reference while you enter the room dimensions.</p></header>
    {error && <p className="error" role="alert">{error}</p>}
    {job && jobId ? <div className="scan-layout">
      <section className="panel drawing-panel">
        <header className="panel-heading"><h2>Walkthrough</h2><span>{formatBytes(job.size_bytes)}</span></header>
        <div className="scan-video-wrap"><video className="scan-video" src={getJobVideoUrl(jobId)} controls playsInline /></div>
      </section>
      <aside className="panel panel-padded form-stack">
        <h2>Recording details</h2>
        <dl className="job-fields"><div><dt>File</dt><dd>{job.video_filename ?? "—"}</dd></div>
          <div><dt>Measured length</dt><dd>{job.known_length_m == null ? "—" : job.known_length_m + " m"}</dd></div>
          {job.known_length_note && <div><dt>Note</dt><dd>{job.known_length_note}</dd></div>}</dl>
        <Link className="btn btn-primary" to="/room/new">Create floor plan</Link>
      </aside>
    </div> : !error && <p role="status">Loading recording…</p>}
  </div>;
}
