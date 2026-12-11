import React, { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { Check, Copy } from 'lucide-react'
import { copyToClipboard } from '../../utils/clipboard'

interface FormattedMessageProps {
  text: string
  accent?: 'annie' | 'ultron' | 'user' | 'system'
}

/**
 * Strips Markdown & LaTeX markup for compact speech bubbles and spoken TTS.
 */
export function stripFormattingForPreview(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/\[emotion:\s*[a-zA-Z]+\]\s*/gi, '')
    .replace(/\[(image|video):\s*[^\]]+\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' [code snippet] ')
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, expr) => ` ${simplifyLatexForSpeech(expr)} `)
    .replace(/\$([^$\n]+)\$/g, (_, expr) => simplifyLatexForSpeech(expr))
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, expr) => ` ${simplifyLatexForSpeech(expr)} `)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, expr) => simplifyLatexForSpeech(expr))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function simplifyLatexForSpeech(expr: string): string {
  return expr
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 over $2')
    .replace(/\\le\b/g, ' less than or equal to ')
    .replace(/\\ge\b/g, ' greater than or equal to ')
    .replace(/\\neq\b/g, ' not equal to ')
    .replace(/\\times\b/g, ' times ')
    .replace(/\\div\b/g, ' divided by ')
    .replace(/\\pm\b/g, ' plus or minus ')
    .replace(/\\sqrt\{([^}]+)\}/g, 'square root of $1')
    .replace(/[_^{}\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalizes LLM LaTeX delimiters (\(..\), \[..\]) outside fenced code blocks
 * and untangles common "**$x$**" bold-around-dollar quirks so remark-math parses cleanly.
 */
function normalizeMarkdownAndMath(raw: string): string {
  if (!raw) return ''
  const segments = raw.split(/(```[\s\S]*?```)/g)
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg // Leave fenced code blocks untouched
      return seg
        .replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => `$${inner.trim()}$`)
        .replace(/\*\*(\$[^$\n]+?\$)\*\*/g, '$1')
    })
    .join('')
}

const CodeBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const ok = await copyToClipboard(code)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <div className="my-2 rounded-xl overflow-hidden border border-white/15 bg-slate-950/95 shadow-inner">
      <div className="flex items-center justify-between px-3 py-1 bg-slate-900/90 border-b border-white/10 text-[10px] text-slate-400 font-mono">
        <span className="uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer"
          title="Copy code"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[11px] leading-relaxed font-mono text-cyan-100 m-0">
        <code>{code}</code>
      </pre>
    </div>
  )
}

export const FormattedMessage: React.FC<FormattedMessageProps> = ({ text, accent = 'annie' }) => {
  const headingTint =
    accent === 'ultron'
      ? 'text-red-300'
      : accent === 'user'
      ? 'text-white'
      : accent === 'system'
      ? 'text-cyan-300'
      : 'text-pink-300'

  const bulletMarkerTint =
    accent === 'ultron'
      ? 'marker:text-red-400'
      : accent === 'user'
      ? 'marker:text-indigo-200'
      : 'marker:text-pink-400'

  const borderTint =
    accent === 'ultron'
      ? 'border-red-500/40'
      : accent === 'user'
      ? 'border-white/30'
      : 'border-pink-500/40'

  // Split out [image: ...] and [video: ...] tags while rendering surrounding Markdown/LaTeX richly
  const mediaRegex = /\[(image|video):\s*(.+?)\]/gi
  const chunks: Array<{ type: 'markdown' | 'image' | 'video'; value: string }> = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = mediaRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      chunks.push({ type: 'markdown', value: text.slice(lastIndex, match.index) })
    }
    const kind = match[1].toLowerCase() === 'video' ? 'video' : 'image'
    chunks.push({ type: kind, value: match[2].trim() })
    lastIndex = mediaRegex.lastIndex
  }
  if (lastIndex < text.length) {
    chunks.push({ type: 'markdown', value: text.slice(lastIndex) })
  }
  if (chunks.length === 0) {
    chunks.push({ type: 'markdown', value: text })
  }

  return (
    <div className="select-text space-y-1.5 text-[12.5px] leading-relaxed break-words">
      {chunks.map((chunk, idx) => {
        if (chunk.type === 'image') {
          return (
            <div key={`img-${idx}`} className="my-2 rounded-xl overflow-hidden border border-white/10 shadow-lg bg-black/50">
              <img src={chunk.value} alt="Generated Media" className="w-full h-auto object-cover max-h-[300px]" />
            </div>
          )
        }
        if (chunk.type === 'video') {
          return (
            <div key={`vid-${idx}`} className="my-2 rounded-xl overflow-hidden border border-white/10 shadow-lg bg-black">
              <video src={chunk.value} autoPlay loop muted playsInline controls className="w-full h-auto object-cover max-h-[300px]" />
            </div>
          )
        }

        const normalized = normalizeMarkdownAndMath(chunk.value)
        return (
          <ReactMarkdown
            key={`md-${idx}`}
            remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
            rehypePlugins={[rehypeKatex]}
            components={{
              h1: ({ children }) => (
                <h1 className={`text-[15px] font-bold mt-2.5 mb-1.5 pb-1 border-b border-white/10 ${headingTint}`}>
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className={`text-[14px] font-bold mt-2.5 mb-1 pb-0.5 border-b border-white/10 ${headingTint}`}>
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className={`text-[13px] font-bold mt-2 mb-1 ${headingTint}`}>{children}</h3>
              ),
              h4: ({ children }) => (
                <h4 className="text-[12.5px] font-semibold mt-1.5 mb-1 text-cyan-200">{children}</h4>
              ),
              p: ({ children }) => <p className="my-1.5 leading-relaxed first:mt-0 last:mb-0">{children}</p>,
              strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
              em: ({ children }) => <em className="italic text-slate-200/95">{children}</em>,
              ul: ({ children }) => (
                <ul className={`list-disc pl-4 my-1.5 space-y-1 ${bulletMarkerTint}`}>{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className={`list-decimal pl-4 my-1.5 space-y-1 ${bulletMarkerTint}`}>{children}</ol>
              ),
              li: ({ children }) => <li className="leading-relaxed pl-0.5">{children}</li>,
              blockquote: ({ children }) => (
                <blockquote className={`border-l-2 ${borderTint} pl-3 py-1 my-2 bg-white/5 rounded-r-lg text-slate-200/90 italic`}>
                  {children}
                </blockquote>
              ),
              hr: () => <hr className="my-2.5 border-white/10" />,
              a: ({ href, children }) => (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-300 underline decoration-cyan-400/50 hover:text-cyan-200"
                >
                  {children}
                </a>
              ),
              table: ({ children }) => (
                <div className="my-2 overflow-x-auto rounded-xl border border-white/15 bg-slate-950/60">
                  <table className="w-full text-left border-collapse text-[11px]">{children}</table>
                </div>
              ),
              thead: ({ children }) => <thead className="bg-white/10 text-slate-100 font-semibold">{children}</thead>,
              th: ({ children }) => <th className="px-2.5 py-1.5 border-b border-white/15">{children}</th>,
              td: ({ children }) => <td className="px-2.5 py-1.5 border-b border-white/10 text-slate-200">{children}</td>,
              pre: ({ children }) => <>{children}</>,
              code: ({ className, children, ...props }) => {
                const matchLang = /language-([a-zA-Z0-9_-]+)/.exec(className || '')
                const codeString = String(children).replace(/\n$/, '')
                const isBlock = Boolean(matchLang) || codeString.includes('\n')
                if (isBlock) {
                  return <CodeBlock language={matchLang?.[1]} code={codeString} />
                }
                return (
                  <code
                    className="px-1.5 py-0.5 rounded-md bg-slate-800/90 border border-white/10 font-mono text-[11px] text-cyan-200"
                    {...props}
                  >
                    {children}
                  </code>
                )
              },
            }}
          >
            {normalized}
          </ReactMarkdown>
        )
      })}
    </div>
  )
}
