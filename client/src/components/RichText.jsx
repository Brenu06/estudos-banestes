/** Texto com destaques **assim** (palavras em negrito nos enunciados). */
export default function RichText({ text }) {
  const parts = String(text ?? '').split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : p))}</>;
}

/** Remove a marcação (para listas resumidas e textos copiados). */
export const plain = (text) => String(text ?? '').replace(/\*\*(.+?)\*\*/g, '$1');
