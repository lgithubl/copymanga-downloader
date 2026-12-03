// 在独立子进程里下载 VNDB dump 并生成索引：峰值内存几百 MB，跑完进程退出、内存全部还给系统，
// 不会让主服务一直占着。由 server.mjs 的 startVndbDumpRefresh 用 child_process.fork 启动，
// 进度和结果通过 IPC 发回：{ type: 'progress', phase, bytes, total } / { type: 'done', result } / { type: 'error', message }
import { refreshVndbDump, refreshVndbIndexFromRelease } from './vndb-dump.mjs'

// indexUrl 有值 = 下预构建索引（GitHub release）；空 = 从官方 dump 自己生成
const [dir, url, force, indexUrl] = process.argv.slice(2)
let last = 0
try {
  const refresh = indexUrl ? refreshVndbIndexFromRelease : refreshVndbDump
  const result = await refresh({
    dir,
    url,
    indexUrl,
    force: force === '1',
    onProgress: (progress) => {
      const now = Date.now()
      if (progress.phase === 'download' && now - last < 500) return   // 下载进度最多半秒报一次
      last = now
      process.send?.({ type: 'progress', ...progress })
    },
  })
  process.send?.({ type: 'done', result })
} catch (error) {
  process.send?.({ type: 'error', message: error?.message || String(error) })
  process.exitCode = 1
} finally {
  // IPC 通道开着进程不会退出
  process.disconnect?.()
}
