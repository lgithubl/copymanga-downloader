export const CROWD_STORY_LABELS = ['^(\\d{3})-\\d{3}[a-z]*$', '^(\\d{2})-\\d{3}[a-z]*$', '^(\\d{2,3})-\\d{3}-\\d{3}[a-z]*$', '^scene_(\\d+)-\\d+[a-z]*$']
const compiled=new Map()
export function crowdStoryMatch(label, patterns = CROWD_STORY_LABELS) {
  for (const source of patterns) {
    // These are administrator-supplied label patterns, bounded against accidental oversized patterns/labels.
    if (typeof source !== 'string' || source.length > 256 || String(label).length > 128) continue
    // Label rules do not need backreferences or repeated groups; reject them before any matching.
    if(/\\[1-9]|\)[+*{]/.test(source))continue
    if(!compiled.has(source)){try{compiled.set(source,new RegExp(source))}catch{compiled.set(source,null)}if(compiled.size>256)compiled.clear()}
    const m=compiled.get(source)?.exec(label);if(m?.[0]===label)return m
  }
  return null
}
