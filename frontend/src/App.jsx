import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { WorkspaceProvider } from './context/WorkspaceContext'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import SetupPage from './pages/SetupPage'
import ChatPage from './pages/ChatPage'
import FileManager from './pages/FileManager'
import EventDashboard from './pages/EventDashboard'

function App() {
  return (
    <WorkspaceProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/files" element={<FileManager />} />
          <Route path="/events" element={<EventDashboard />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </WorkspaceProvider>
  )
}

export default App
