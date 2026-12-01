// Native engines can attach more than one simultaneous speaker to one line.
// Ordinary voice commands share one playback channel; use independent one-shot
// slots for those lines, clearing them when the next line starts (also on seek).
export function nativeVoiceCommands(commands, prefix, token) {
  const voices = commands.filter((c) => c.op === 'voice' && c.src)
  if (voices.length < 2) return [{ op: 'bgvoiceOff', prefix }, ...commands]
  let index = 0
  return [
    { op: 'bgvoiceOff', prefix },
    { op: 'voiceStop' },
    ...commands.map((c) =>
      c.op === 'voice' && c.src
        ? { ...c, op: 'bgvoice', slot: prefix + index++, kind: 'voice', loop: false, token }
        : c,
    ),
  ]
}
