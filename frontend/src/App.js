import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { VersionBadge } from "@/components/VersionBadge";
import { AuthProvider, ProtectedRoute } from "@/context/AuthContext";
import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import ExamBuilder from "@/pages/ExamBuilder";
import Results from "@/pages/Results";
import ExamPreview from "@/pages/ExamPreview";
import StudentExam from "@/pages/StudentExam";
import Classes from "@/pages/Classes";
import Users from "@/pages/Users";
import ChangePassword from "@/pages/ChangePassword";
import Secretariat from "@/pages/Secretariat";
import { ServerWarmup } from "@/components/ServerWarmup";

function App() {
  return (
    <div className="App">
      <ServerWarmup />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/connexion" element={<Login />} />
            <Route path="/examen" element={<StudentExam />} />
            <Route path="/enseignant" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/enseignant/examens/nouveau" element={<ProtectedRoute><ExamBuilder /></ProtectedRoute>} />
            <Route path="/enseignant/examens/:id" element={<ProtectedRoute><ExamBuilder /></ProtectedRoute>} />
            <Route path="/enseignant/examens/:id/resultats" element={<ProtectedRoute><Results /></ProtectedRoute>} />
            <Route path="/enseignant/examens/:id/apercu" element={<ProtectedRoute><ExamPreview /></ProtectedRoute>} />
            <Route path="/enseignant/classes" element={<ProtectedRoute><Classes /></ProtectedRoute>} />
            <Route path="/enseignant/comptes" element={<ProtectedRoute><Users /></ProtectedRoute>} />
            <Route path="/secretariat" element={<ProtectedRoute><Secretariat /></ProtectedRoute>} />
            <Route path="/enseignant/mot-de-passe" element={<ProtectedRoute><ChangePassword /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
      <Toaster position="top-right" richColors />
      <VersionBadge />
    </div>
  );
}

export default App;
