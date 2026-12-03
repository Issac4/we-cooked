import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';

/**
 * Step, description and note text. Raw HTML is never rendered; links open in a new tab.
 * `breaks` keeps a single Enter as a new line, for text people type freely (notes).
 */
export function Markdown({ children, breaks = false }: { children: string; breaks?: boolean }) {
  return (
    <div className="wc-markdown">
      <ReactMarkdown
        remarkPlugins={breaks ? [remarkBreaks] : []}
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {c}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
