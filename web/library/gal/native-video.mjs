import { spawn } from 'node:child_process'
// Existing image ffmpeg only. Original local video -> browser-compatible MP4;
// no shell, network inputs, package installation or decoder downloads.
export function nativeVideoMp4(file) {
  const buffered = Buffer.isBuffer(file)
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        buffered ? 'pipe:0' : file,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
        'pipe:1',
      ],
      { stdio: [buffered ? 'pipe' : 'ignore', 'pipe', 'pipe'] },
    )
    const chunks = []
    let bytes = 0,
      error = '',
      failed = false
    const fail = (e) => {
        if (failed) return
        failed = true
        clearTimeout(timer)
        child.kill('SIGTERM')
        reject(e)
      },
      timer = setTimeout(() => fail(Error('Native video conversion timeout (10 min)')), 600000)
    child.stdout.on('data', (b) => {
      bytes += b.length
      if (bytes > 512 * 1024 * 1024) fail(Error('Native video output exceeds512MiB'))
      else chunks.push(b)
    })
    child.stderr.on('data', (b) => {
      if (error.length < 16384) error += b.toString()
    })
    child.on('error', (e) => fail(Error('Existing ffmpeg unavailable: ' + e.message)))
    if (buffered) { child.stdin.on('error', e => { if (e.code !== 'EPIPE') fail(e) }); child.stdin.end(file) }
    child.on('close', (code) => {
      clearTimeout(timer)
      if (failed) return
      if (code !== 0 || !bytes) reject(Error('Native video conversion failed: ' + error.slice(-2000)))
      else resolve(Buffer.concat(chunks, bytes))
    })
  })
}
