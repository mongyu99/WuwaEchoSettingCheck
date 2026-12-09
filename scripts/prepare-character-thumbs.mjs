// public/characters/*.webp(610x840 원본)로 작은 얼굴 썸네일을 만들어 public/characters/thumb/ 에 저장합니다.
// 캐릭터 고르기 창·추천 목록처럼 얼굴을 작게(28~56px) 보여 주는 곳은 이 썸네일을 씁니다(한 장 ~130KB → 수 KB).
//
// 사용법: npm run prepare-character-thumbs
// 운영 반영(backend/local-seed/dump-content.sh --apply)이 이미지를 올리기 전에 자동으로 돌립니다.
// 썸네일이 없거나 원본보다 오래된 것만 새로 만듭니다(그대로인 파일은 안 건드려서 브라우저 캐시가 유지됨).
// 위쪽(얼굴)을 남기도록 위 기준으로 잘라 정사각형에 가깝게 만듭니다.

import { readdir, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const SRC_DIR = fileURLToPath(new URL('../public/characters/', import.meta.url))
const OUT_DIR = join(SRC_DIR, 'thumb')
const SIZE = 128 // 56px 칸을 2배 화면(레티나)까지 선명하게

sharp.cache(false)

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const files = (await readdir(SRC_DIR)).filter((f) => f.endsWith('.webp'))
  let total = 0
  let made = 0
  for (const file of files) {
    const src = await stat(join(SRC_DIR, file))
    const old = await stat(join(OUT_DIR, file)).catch(() => null)
    if (old && old.mtimeMs >= src.mtimeMs) continue
    made++
    const out = await sharp(join(SRC_DIR, file))
      .resize(SIZE, SIZE, { fit: 'cover', position: 'top' })
      .webp({ quality: 75 })
      .toFile(join(OUT_DIR, file))
    total += out.size ?? 0
  }
  console.log(`썸네일 ${made}장 새로 만듦 (원본 ${files.length}장, 새로 만든 것 총 ${(total / 1024).toFixed(0)}KB) → ${OUT_DIR}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
