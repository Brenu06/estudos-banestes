import { useEffect, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { api } from './api.js';
import { AuthCtx } from './context.jsx';
import { Spinner } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import ConcursoLayout from './components/ConcursoLayout.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Cronograma from './pages/Cronograma.jsx';
import Calendario from './pages/Calendario.jsx';
import Disciplinas from './pages/Disciplinas.jsx';
import Apostila from './pages/Apostila.jsx';
import Conteudo from './pages/Conteudo.jsx';
import Edital from './pages/Edital.jsx';
import Questoes from './pages/Questoes.jsx';
import Simulados from './pages/Simulados.jsx';
import SimuladoRun from './pages/SimuladoRun.jsx';
import Revisoes from './pages/Revisoes.jsx';
import CadernoErros from './pages/CadernoErros.jsx';
import Flashcards from './pages/Flashcards.jsx';
import Assistente from './pages/Assistente.jsx';
import Relatorios from './pages/Relatorios.jsx';
import Configuracoes from './pages/Configuracoes.jsx';

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => {
    api.get('/auth/me').then(setUser).catch(() => setUser(null));
  }, []);
  if (user === undefined) return <Spinner />;
  return (
    <AuthCtx.Provider value={{ user, setUser }}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        {!user && <Route path="*" element={<Navigate to="/login" replace />} />}
        {user && (
          <>
            <Route path="/" element={<Home />} />
            <Route path="/c/:cid" element={<ConcursoLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="cronograma" element={<Cronograma />} />
              <Route path="calendario" element={<Calendario />} />
              <Route path="disciplinas" element={<Disciplinas />} />
              <Route path="conteudo/:topicId" element={<Conteudo />} />
              <Route path="apostila" element={<Apostila />} />
              <Route path="apostila/:num" element={<Apostila />} />
              <Route path="edital" element={<Edital />} />
              <Route path="questoes" element={<Questoes />} />
              <Route path="simulados" element={<Simulados />} />
              <Route path="simulados/:sid" element={<SimuladoRun />} />
              <Route path="revisoes" element={<Revisoes />} />
              <Route path="erros" element={<CadernoErros />} />
              <Route path="flashcards" element={<Flashcards />} />
              <Route path="assistente" element={<Assistente />} />
              <Route path="relatorios" element={<Relatorios />} />
              <Route path="configuracoes" element={<Configuracoes />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Routes>
    </AuthCtx.Provider>
  );
}
