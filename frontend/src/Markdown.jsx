import { useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/github-dark.css'
import './markdown.css'

function Code({ node, ...props }) {
  const ref = useRef(null)
  const [done, setDone] = useState(false)
  const copy = () => navigator.clipboard?.writeText(ref.current.innerText).then(() => setDone(true))
  return (
    <div>
      <button onClick={copy} className="text-xs underline">{done ? 'Copied' : 'Copy code'}</button>
      <pre ref={ref} {...props} />
    </div>
  )
}

export default function Markdown({ text }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{ pre: Code }}>{text}</ReactMarkdown>
    </div>
  )
}
