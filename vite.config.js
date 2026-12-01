import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages에 배포할 때는 저장소 이름으로 base를 맞춰줘야 합니다.
// 예: https://<username>.github.io/wuwa-echo-setting-check/
// 로 배포한다면 base를 '/wuwa-echo-setting-check/' 로 바꿔주세요.
// OCR 샘플 저장 플러그인(scripts/)은 개발 서버에서만 불러옵니다.
// 운영 이미지 빌드는 scripts/ 폴더를 복사하지 않으므로(.dockerignore) 빌드 때는 아예 읽지 않습니다.
// 빌드가 끝나면 화면 주소마다 제목·설명·대표 주소만 바꾼 HTML(dist/build.html, dist/live-check.html …)을 만듭니다.
// 화면 내용은 여전히 JS가 그리지만, JS를 못 돌리는 검색 봇(네이버 등)과 링크 미리보기도 화면별 제목·설명은 읽을 수 있습니다.
// 본문도 비어 보이지 않게, 로딩 화면에 화면 이름(h1)과 설명 한 줄을 넣어 둡니다. JS가 뜨면 React가 이 자리를 통째로 바꿉니다.
// nginx.conf가 /live-check 요청에 live-check.html을 내줍니다.
function routeHtmlPlugin() {
  let outDir = 'dist'
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return {
    name: 'route-html',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    async closeBundle() {
      const fs = await import('node:fs/promises')
      const path = await import('node:path')
      const { ROUTES, SITE_URL } = await import(new URL('./src/config/routes.js', import.meta.url).href)
      const base = await fs.readFile(path.resolve(outDir, 'index.html'), 'utf8')
      for (const r of ROUTES) {
        const title = esc(r.title)
        const desc = esc(r.description)
        // h1: 제목에서 뒤의 사이트 이름(" | 명체크", " - 명체크")을 뺀 부분
        const heading = esc(r.title.replace(/\s[|-]\s명체크$/, ''))
        const html = base
          .replace('<p class="boot-text">', `<h1 class="boot-title">${heading}</h1>
        <p class="boot-desc">${desc}</p>
        <p class="boot-text">`)
          .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
          .replace(/(<meta name="description" content=")[^"]*/, `$1${desc}`)
          .replace(/(<meta property="og:title" content=")[^"]*/, `$1${title}`)
          .replace(/(<meta property="og:description" content=")[^"]*/, `$1${desc}`)
          .replace(/(<meta property="og:url" content=")[^"]*/, `$1${SITE_URL}${r.path}`)
          .replace(/(<link rel="canonical" href=")[^"]*/, `$1${SITE_URL}${r.path}`)
        await fs.writeFile(path.resolve(outDir, r.path === '/' ? 'index.html' : `${r.path.slice(1)}.html`), html)
      }
      await writeCharacterPages({ fs, path, outDir, base, esc, SITE_URL })
    },
  }
}

/**
 * 캐릭터별 빌드 페이지(dist/build/<id>.html)와 sitemap 주소를 만듭니다. 검색에서 "명조 ○○ 에코 세팅"으로 들어올 수 있게
 * 제목·설명·본문에 그 캐릭터의 공개 정보(유효 옵션, 추천 세트, 추천 무기)를 넣습니다.
 * 캐릭터 데이터는 빌드할 때 운영 API(/api/catalog)에서 받습니다(CATALOG_URL로 바꿀 수 있음).
 * 받지 못하면 캐릭터 페이지만 건너뜁니다(빌드는 그대로 성공, /build/<id>는 nginx가 build.html로 대신 내줌).
 */
async function writeCharacterPages({ fs, path, outDir, base, esc, SITE_URL }) {
  const url = process.env.CATALOG_URL || `${SITE_URL}/api/catalog`
  let d
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    d = await res.json()
  } catch (err) {
    console.warn(`[route-html] 캐릭터 페이지를 건너뜁니다: ${url} (${err.message})`)
    return
  }
  const byChara = (rows) =>
    rows.reduce((m, r) => ((m[r.chara_id] ??= []).push(r), m), {})
  const bySort = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
  const options = byChara(d.validOptions.filter((r) => (r.kind ?? 'SUB') === 'SUB'))
  const weapons = byChara(d.recommendedWeapons)
  const combos = byChara(d.echoComboParts)
  const weaponName = Object.fromEntries(d.weapons.map((w) => [w.id, w.name]))
  const setName = Object.fromEntries(d.echoSets.map((x) => [x.id, x.name]))

  await fs.mkdir(path.resolve(outDir, 'build'), { recursive: true })
  const urls = []
  for (const c of d.characters) {
    // HP와 HP%처럼 %만 다른 옵션은 이름 하나로 묶습니다.
    const opts = [...new Set((options[c.id] ?? []).sort(bySort).map((r) => r.label.replace(/%$/, '')))]
    if (opts.length === 0 || c.status === 'UPCOMING') continue // 데이터가 아직 없는(출시 전) 캐릭터는 만들지 않음
    const firstCombo = (combos[c.id] ?? []).filter((r) => r.combo_no === Math.min(...combos[c.id].map((x) => x.combo_no))).sort(bySort)
    const sets = firstCombo.map((r) => `${setName[r.set_id] ?? r.set_id} ${r.piece_count}세트`).join(' + ')
    const wps = (weapons[c.id] ?? []).sort(bySort).map((r) => weaponName[r.weapon_id]).filter(Boolean).slice(0, 3).join(', ')
    const title = `명조 ${c.name} 에코 세팅 유효 옵션 | 명체크`
    const desc = [
      `${c.name} 유효 옵션: ${opts.join(', ')}.`,
      sets && `추천 세트: ${sets}.`,
      wps && `추천 무기: ${wps}.`,
      '에코 스크린샷을 올리면 점수와 최종 스탯, 교체 우선순위를 알려 줘요.',
    ]
      .filter(Boolean)
      .join(' ')
    const pagePath = `/build/${c.id}`
    const html = base
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
      .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(desc)}`)
      .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`)
      .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(desc)}`)
      .replace(/(<meta property="og:url" content=")[^"]*/, `$1${SITE_URL}${pagePath}`)
      .replace(/(<link rel="canonical" href=")[^"]*/, `$1${SITE_URL}${pagePath}`)
      .replace('<p class="boot-text">', `<h1 class="boot-title">${esc(`명조 ${c.name} 에코 세팅`)}</h1>
        <p class="boot-desc">${esc(desc)}</p>
        <p class="boot-text">`)
    await fs.writeFile(path.resolve(outDir, 'build', `${c.id}.html`), html)
    urls.push(`${SITE_URL}${pagePath}`)
  }

  // sitemap.xml(public에서 복사된 것) 끝에 캐릭터 주소를 붙입니다.
  const sitemapPath = path.resolve(outDir, 'sitemap.xml')
  const sitemap = await fs.readFile(sitemapPath, 'utf8')
  const extra = urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')
  await fs.writeFile(sitemapPath, sitemap.replace('</urlset>', `${extra}\n</urlset>`))
  console.log(`[route-html] 캐릭터 페이지 ${urls.length}개`)
}

export default defineConfig(async ({ command }) => ({
  // 경로를 글자 그대로 쓰면 설정 파일을 묶을 때 미리 찾아 버려서, URL로 만들어 실행 중에만 불러옵니다.
  plugins: [react(), routeHtmlPlugin(), ...(command === 'serve' ? [(await import(new URL('./scripts/ocrSamplePlugin.js', import.meta.url).href)).default()] : [])],
  // 화면 주소(/live-check, /help/ …)에서도 JS·이미지를 사이트 루트 기준으로 찾도록 절대 경로를 씁니다('./'면 /help/assets/…로 찾음).
  base: '/',
  server: {
    watch: {
      // Visual Studio가 생성하는 .vs 폴더 안 인덱스 파일이 잠겨 있어
      // Vite의 파일 감시가 EBUSY 에러를 내는 것을 방지합니다.
      // Docker 개발 서버는 폴더를 주기적으로 훑어(polling) 변경을 찾으므로, 소스 외 폴더는 감시에서 뺍니다.
      ignored: [
        '**/.vs/**',
        '**/node_modules/**',
        '**/.git/**',
        '**/backend/**',
        '**/dist/**',
        '**/archive/**',
        '**/raw-*/**',
      ],
    },
  },
}))
