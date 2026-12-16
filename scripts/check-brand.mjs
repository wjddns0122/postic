#!/usr/bin/env node
// 손님·직원에게 보이는 이름이 EGONHAUS인지, 구글 콜백 rewrite와 /privacy 라우트가 있는지 확인한다.
// 사용: node scripts/check-brand.mjs  (문제가 있으면 목록을 찍고 exit 1)
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const CALLBACK = {
  source: '/oauth/google/callback',
  destination: 'https://hnnsiqgiibqgiyskdxyj.supabase.co/functions/v1/google-sheets/callback',
}
const problems = []

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return p === join('src', 'types') ? [] : files(p)
    return /\.(ts|tsx)$/.test(name) ? [p] : []
  })
}

const isComment = (line) => /^\s*(\/\/|\/\*|\*)/.test(line)

for (const file of ['index.html', ...files('src')]) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (line.includes('POSTIC') && !isComment(line)) problems.push(`${file}:${i + 1} shows POSTIC: ${line.trim()}`)
    })
}

const rewrites = JSON.parse(readFileSync('vercel.json', 'utf8')).rewrites ?? []
const [first, second, last] = [rewrites[0], rewrites[1], rewrites[rewrites.length - 1]]
if (first?.source !== CALLBACK.source || first?.destination !== CALLBACK.destination)
  problems.push('vercel.json: first rewrite must send /oauth/google/callback to the google-sheets function')
if (second?.source !== '/' || second?.destination !== '/egon/index.html')
  problems.push('vercel.json: second rewrite must serve the EGON HAUS customer page at /')
if (last?.source !== '/(.*)' || last?.destination !== '/index.html')
  problems.push('vercel.json: last rewrite must be the SPA catch-all /(.*) -> /index.html')

if (!/path="\/privacy"/.test(readFileSync(join('src', 'main.tsx'), 'utf8'))) problems.push('src/main.tsx: no /privacy route')

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('brand ok')
