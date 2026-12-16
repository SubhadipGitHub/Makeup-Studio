import { Fragment, type ReactNode } from 'react';

/** Minimal, safe markdown: ## headings, paragraphs, - lists, **bold**, *italic*, [text](url). No raw HTML. */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith('**')) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('[')) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      const href = lm?.[2] ?? '#';
      const safe = /^(https?:|mailto:|tel:|\/)/.test(href) ? href : '#';
      out.push(<a key={k} href={safe} rel="noopener noreferrer">{lm?.[1]}</a>);
    } else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source, className }: { source: string | null | undefined; className?: string }) {
  if (!source) return null;
  const blocks = source.replace(/\r\n/g, '\n').split(/\n{2,}/);
  return (
    <div className={className ?? 'prose'}>
      {blocks.map((block, bi) => {
        const lines = block.split('\n');
        const parts: ReactNode[] = [];
        let list: string[] = [];
        let para: string[] = [];
        const flushList = () => {
          if (list.length) parts.push(<ul key={`l${bi}-${parts.length}`}>{list.map((li, j) => <li key={j}>{inline(li, `${bi}-li${j}`)}</li>)}</ul>);
          list = [];
        };
        const flushPara = () => {
          if (para.length) parts.push(<p key={`p${bi}-${parts.length}`}>{para.map((p, j) => <Fragment key={j}>{j > 0 && <br />}{inline(p, `${bi}-p${j}`)}</Fragment>)}</p>);
          para = [];
        };
        lines.forEach((line) => {
          const h = /^(#{1,3})\s+(.*)$/.exec(line);
          if (h) {
            flushList(); flushPara();
            const level = h[1].length;
            const content = inline(h[2], `${bi}-h`);
            parts.push(level === 1 ? <h2 key={`h${bi}-${parts.length}`}>{content}</h2> : level === 2 ? <h3 key={`h${bi}-${parts.length}`}>{content}</h3> : <h4 key={`h${bi}-${parts.length}`}>{content}</h4>);
          } else if (/^[-*]\s+/.test(line)) {
            flushPara();
            list.push(line.replace(/^[-*]\s+/, ''));
          } else if (line.trim()) {
            flushList();
            para.push(line.replace(/^>\s?/, ''));
          }
        });
        flushList(); flushPara();
        return <Fragment key={bi}>{parts}</Fragment>;
      })}
    </div>
  );
}
