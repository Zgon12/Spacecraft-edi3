import { lazy, Suspense } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes } from "react-router-dom";
import HomePage from "./pages/HomePage";
import RoomSetupPage from "./pages/RoomSetupPage";
import FurniturePage from "./pages/FurniturePage";
import PlanEditorPage from "./pages/PlanEditorPage";
import OptimizePage from "./pages/OptimizePage";
import "./index.css";

const HomeProjectPage = lazy(() => import("./pages/HomeProjectPage"));
const Room3DPage = lazy(() => import("./pages/Room3DPage"));
const ScanPage = lazy(() => import("./pages/ScanPage"));
const JobStatusPage = lazy(() => import("./pages/JobStatusPage"));

export default function App() {
  return (
    <BrowserRouter>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="site-header__inner shell">
          <Link to="/" className="wordmark"><span className="brand-mark" aria-hidden="true" />SpaceCraft<span className="version">2.0</span></Link>
          <nav aria-label="Main navigation">
            <NavLink to="/" end>Rooms</NavLink>
            <NavLink to="/demo-3d">3D sample</NavLink>
            <NavLink to="/scan">Capture</NavLink>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<div className="page"><p role="status">Loading view…</p></div>}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/demo-3d" element={<Room3DPage />} />
            <Route path="/scan" element={<ScanPage />} />
            {import.meta.env.VITE_HOSTED_DEMO !== "1" &&
              <Route path="/scan/jobs/:jobId" element={<JobStatusPage />} />}
            <Route path="/home/new" element={<HomeProjectPage />} />
            <Route path="/home/:homeId" element={<HomeProjectPage />} />
            <Route path="/room/new" element={<RoomSetupPage />} />
            <Route path="/room/:roomId/furniture" element={<FurniturePage />} />
            <Route path="/room/:roomId/plan" element={<PlanEditorPage />} />
            <Route path="/room/:roomId/optimize" element={<OptimizePage />} />
            <Route path="/room/:roomId/3d" element={<Room3DPage />} />
            <Route path="*" element={<div className="page"><h1>Page not found</h1><Link to="/" className="btn btn-primary">Back to rooms</Link></div>} />
          </Routes>
        </Suspense>
      </main>
    </BrowserRouter>
  );
}
