#!/usr/bin/env node
// 生成 VNDB 预构建索引包（给 .github/workflows/vndb-index.yml 用，也可以本地跑）：
//   node scripts/build-vndb-index.mjs <输出目录> [官方 dump 地址]
// 输出 vndb-index-v<版本>.tar.gz（索引文件）和同名 .json（版本、来源 dump、作品数、大小、sha256），
// 两个都上传到 release；服务端「刷新 VNDB dump」先下 .json 判断要不要下包。需要 Node 22.15+（zstd）和系统的 tar。
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { buildVndbIndexPackage } = await import(path.join(root, 'web/library/vndb-dump.mjs'))
const run = promisify(execFile)

const outDir = path.resolve(process.argv[2] || '')
const url = process.argv[3] || 'https://dl.vndb.org/dump/vndb-db-latest.tar.zst'
if (!process.argv[2]) { console.error('用法: build-vndb-index.mjs <输出目录> [官方 dump 地址]'); process.exit(2) }

const workDir = await mkdtemp(path.join(os.tmpdir(), 'vndb-index-'))
let last = 0
try {
  const out = await buildVndbIndexPackage({
    url,
    outDir,
    workDir,
    onProgress: ({ phase, bytes, total }) => {
      const now = Date.now()
      if (phase === 'download' && now - last < 10000) return
      last = now
      console.log(`[${phase}] ${(bytes / 1048576).toFixed(0)}${total ? ` / ${(total / 1048576).toFixed(0)}` : ''} MB`)
    },
    tarImpl: (file, dir, names) => run('tar', ['-czf', file, '-C', dir, ...names]),
  })
  const meta = JSON.parse(await readFile(out.meta, 'utf8'))
  console.log(`完成：${meta.vns} 部作品，${meta.titles} 个标题，来源 ${meta.source}（${meta.dumpTimestamp}），包 ${(meta.size / 1048576).toFixed(1)} MB`)
  console.log(out.package)
  console.log(out.meta)
} finally {
  await rm(workDir, { recursive: true, force: true })
}
