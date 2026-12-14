import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeHighlight from 'rehype-highlight';
import { safeMarkdownUrlTransform } from './markdown-security.ts';

const STRICT_SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter(
    (tag) => !['script', 'iframe', 'object', 'embed', 'style', 'form', 'textarea'].includes(tag),
  ),
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-[a-z0-9-]+$/i]],
    input: [
      ['type', 'checkbox'],
      ['disabled', true],
      ['checked', true, false],
    ],
  },
};

export interface MarkdownPreviewProps {
  readonly content: string;
}

/**
 * Secure GitHub Flavored Markdown renderer:
 * - Raw HTML is NOT parsed (rehype-raw is intentionally omitted)
 * - rehype-sanitize enforces a strict AST allowlist
 * - rehype-highlight highlights fenced code blocks safely via AST spans
 * - External images are blocked by default (never rendered as <img>) to prevent tracking pixels and IP leaks
 */
export default function MarkdownPreview({ content }: MarkdownPreviewProps) {
  return (
    <div className="scripta-markdown" data-testid="markdown-preview">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          [rehypeSanitize, STRICT_SANITIZE_SCHEMA],
          [rehypeHighlight, { detect: false, ignoreMissing: true }],
        ]}
        urlTransform={safeMarkdownUrlTransform}
        components={{
          img({ alt, src }) {
            const safeSrc = typeof src === 'string' ? src : '';
            return (
              <span
                className="scripta-blocked-image"
                role="note"
                data-testid="blocked-external-image"
              >
                [External image blocked for privacy{alt ? `: ${alt}` : ''}
                {safeSrc ? ` (${safeSrc})` : ''}]
              </span>
            );
          },
          a({ href, children, ...rest }) {
            if (!href) {
              return <span>{children}</span>;
            }
            const isAnchor = href.startsWith('#');
            return (
              <a
                href={href}
                {...(!isAnchor ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}
                {...rest}
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
