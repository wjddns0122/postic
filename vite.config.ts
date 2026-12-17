import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      // photo.html: ERP 옷 사진 편집 화면 (자동 누끼 + 쇠 옷걸이). 같은 도메인이라 ERP 로그인을 그대로 쓴다
      input: { main: resolve(__dirname, 'index.html'), photo: resolve(__dirname, 'photo.html') },
    },
  },
})
