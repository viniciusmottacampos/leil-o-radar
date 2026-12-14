import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, Link } from "react-router-dom";
import "./index.css";
import RadarLeiloes from "./pages/RadarLeiloes";
import RadarLeiloesLanding from "./pages/RadarLeiloesLanding";
import AdminRadarLeiloes from "./pages/admin/AdminRadarLeiloes";

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <Routes>
      <Route path="/radar-leiloes" element={<RadarLeiloes />} />
      <Route path="/radar-leiloes-landing-page" element={<RadarLeiloesLanding />} />
      <Route path="/admin/radar-leiloes" element={<div className="min-h-screen bg-background p-6 text-foreground"><AdminRadarLeiloes /></div>} />
      <Route path="*" element={<div id="outra" className="p-6">Outra página do aplicativo. <Link to="/radar-leiloes">Radar</Link></div>} />
    </Routes>
  </BrowserRouter>,
);
