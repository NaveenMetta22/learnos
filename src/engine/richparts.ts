// Models sometimes run the bold-led parts together in one paragraph. Put a blank line before each **Lead-in** that starts a part.
export const splitParts = (text: string): string[] =>
  text
    .replace(/([.!?])[ \t]*\n?[ \t]*(?=\*\*[^*\n]+\*\*)/g, '$1\n\n')
    .replace(/([^\n])\n(?=\*\*)/g, '$1\n\n')
    .split(/\n\s*\n/)
    .filter((t) => t.trim())
