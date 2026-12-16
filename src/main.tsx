import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import { LiveProvider } from './live'
import Admin from './pages/Admin'
import Privacy from './pages/Privacy'
import { EgonRedirect } from './egonRedirect'

// 직원용 ERP는 따로 받는다 (손님 화면 첫 로딩에 포함되지 않게). 손님용 실시간 조회(LiveProvider)도 돌리지 않는다
const ErpApp = lazy(() => import('./erp/ErpApp'))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/privacy" element={<Privacy />} />
        <Route
          path="/erp/*"
          element={
            <Suspense fallback={null}>
              <ErpApp />
            </Suspense>
          }
        />
        <Route
          path="*"
          element={
            <LiveProvider>
              <Routes>
                {/* 손님 화면은 EGON HAUS 페이지(public/egon). 예전 주소는 그쪽으로 보낸다 */}
                <Route path="/admin" element={<Admin />} />
                <Route path="*" element={<EgonRedirect />} />
              </Routes>
            </LiveProvider>
          }
        />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
)
