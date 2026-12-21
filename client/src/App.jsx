import { Navigate, Route, Routes } from 'react-router-dom';
import ChecklistPage from './pages/ChecklistPage.jsx';
import SuccessPage from './pages/SuccessPage.jsx';
import ManagerLayout from './pages/ManagerLayout.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import ReportDetailPage from './pages/ReportDetailPage.jsx';
import EditorPage from './pages/EditorPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<ChecklistPage />} />
      <Route path="/piano" element={<ChecklistPage branchId="piano" lockedBranch />} />
      <Route path="/haari" element={<ChecklistPage branchId="haari" lockedBranch />} />
      <Route path="/success/:id" element={<SuccessPage />} />
      <Route path="/manage" element={<ManagerLayout />}>
        <Route index element={<Navigate to="reports" replace />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="reports/:id" element={<ReportDetailPage />} />
        <Route path="editor" element={<EditorPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
