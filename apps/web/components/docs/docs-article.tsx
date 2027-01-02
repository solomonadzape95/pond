"use client";

import { Check, Copy, Lightbulb, TriangleAlert } from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  docToMarkdown,
  getDocHref,
  getPrevNext,
  type DocBlock,
  type DocCalloutVariant,
  type DocPage,
} from "@/lib/docs/content";

type HeadingBlock = Extract<DocBlock, { type: "heading" }>;
type CodeBlockData = Extract<DocBlock, { type: "code" }>;

const isHeading = (block: DocBlock): block is HeadingBlock => block.type === "heading";

const INLINE_PATTERN = /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|<kbd>[^<]+<\/kbd>)/g;

const renderInline = (text: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) nodes.push(text.slice(lastIndex, index));
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code key={key} className="docs-inline-code">
          {token.slice(1, -1)}
        </code>,
      );
      key += 1;
    } else if (token.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        const [, label, href] = link;
        const content = renderInline(label ?? "");
        if (href?.startsWith("/")) {
          nodes.push(
            <Link key={key} href={href} className="docs-inline-link">
              {content}
            </Link>,
          );
        } else {
          nodes.push(
            <a
              key={key}
              href={href}
              className="docs-inline-link"
              target="_blank"
              rel="noreferrer"
            >
              {content}
            </a>,
          );
        }
        key += 1;
      }
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
      key += 1;
    } else if (token.startsWith("<kbd>")) {
      nodes.push(
        <kbd key={key} className="docs-kbd">
          {token.slice(5, -6)}
        </kbd>,
      );
      key += 1;
    }
    lastIndex = index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
};

const useCopyFeedback = () => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard access can be denied; leave the control ready to try again.
    }
  }, []);

  return { copied, copy };
};

const CopyPageButton = ({ markdown }: { markdown: string }) => {
  const { copied, copy } = useCopyFeedback();
  return (
    <button
      type="button"
      className={`docs-copy-page ${copied ? "is-copied" : ""}`}
      onClick={() => void copy(markdown)}
      aria-label={copied ? "Page Markdown copied" : "Copy page as Markdown"}
    >
      {copied ? (
        <Check size={13} strokeWidth={2} aria-hidden="true" />
      ) : (
        <Copy size={13} strokeWidth={1.8} aria-hidden="true" />
      )}
      <span>{copied ? "Copied" : "Copy page"}</span>
    </button>
  );
};

const CopyCodeButton = ({ code, language }: { code: string; language: string }) => {
  const { copied, copy } = useCopyFeedback();
  return (
    <button
      type="button"
      className={`docs-copy-btn ${copied ? "is-copied" : ""}`}
      onClick={() => void copy(code)}
      aria-label={copied ? "Code copied" : `Copy ${language} code`}
    >
      {copied ? (
        <Check size={12} strokeWidth={2} aria-hidden="true" />
      ) : (
        <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
      )}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
};

const CodeBlock = ({ block }: { block: CodeBlockData }) => {
  const label = [block.filename, block.language].filter(Boolean).join(" · ");
  return (
    <div className="docs-codeblock">
      <div className="docs-codeblock-head">
        <span className="docs-codeblock-label">{label || "code"}</span>
        <CopyCodeButton code={block.code} language={block.language} />
      </div>
      <pre>
        <code>{block.code}</code>
      </pre>
    </div>
  );
};

const CalloutBadge = ({ variant }: { variant: DocCalloutVariant }) => {
  if (variant === "info") {
    return <span aria-hidden="true">i</span>;
  }
  if (variant === "tip") {
    return <Lightbulb size={12} strokeWidth={2} aria-hidden="true" />;
  }
  return <TriangleAlert size={12} strokeWidth={2} aria-hidden="true" />;
};

const ArticleBlock = ({ block }: { block: DocBlock }) => {
  switch (block.type) {
    case "paragraph":
      return <p>{renderInline(block.text)}</p>;
    case "heading":
      if (block.level === 2) {
        return (
          <h2 id={block.id} data-doc-heading="">
            {block.text}
          </h2>
        );
      }
      return (
        <h3 id={block.id} data-doc-heading="">
          {block.text}
        </h3>
      );
    case "callout":
      return (
        <aside
          className={`docs-callout docs-callout--${block.variant}`}
          aria-label={block.title}
        >
          <div className="docs-callout-badge" aria-hidden="true">
            <CalloutBadge variant={block.variant} />
          </div>
          <div className="docs-callout-content">
            <span className="docs-callout-title">{block.title}</span>
            <p className="docs-callout-text">{renderInline(block.text)}</p>
          </div>
        </aside>
      );
    case "code":
      return <CodeBlock block={block} />;
    case "table":
      return (
        <div className="docs-table-wrap">
          <table className="docs-table">
            <thead>
              <tr>
                {block.headers.map((header, index) => (
                  <th key={`${header}-${index}`} scope="col">
                    {renderInline(header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {block.headers.map((_, cellIndex) => (
                    <td key={cellIndex}>{renderInline(row[cellIndex] ?? "")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list":
      return (
        <ul className="docs-list">
          {block.items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    case "steps":
      return (
        <ol className="docs-steps">
          {block.items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ol>
      );
  }
};

export const DocsArticle = ({ doc }: { doc: DocPage }) => {
  const articleRef = useRef<HTMLElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const headings = useMemo(() => doc.blocks.filter(isHeading), [doc.blocks]);
  const markdown = useMemo(() => docToMarkdown(doc), [doc]);
  const { prev, next } = useMemo(() => getPrevNext(doc.slug), [doc.slug]);

  // Live scroll-spy: IntersectionObserver in the top reading band, plus a
  // bottom-edge check so a short final section still highlights its heading.
  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;
    const elements = Array.from(root.querySelectorAll<HTMLElement>("[data-doc-heading]"));
    if (!elements.length) {
      setActiveId(null);
      return;
    }

    setActiveId(elements[0]?.id ?? null);
    const visible = new Map<string, boolean>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).id;
          if (id) visible.set(id, entry.isIntersecting);
        }
        const first = elements.find((element) => visible.get(element.id));
        if (first) setActiveId(first.id);
      },
      { rootMargin: "-84px 0px -66% 0px", threshold: 0 },
    );
    elements.forEach((element) => observer.observe(element));

    const handleScroll = () => {
      const docElement = document.documentElement;
      if (window.innerHeight + window.scrollY >= docElement.scrollHeight - 4) {
        const last = elements[elements.length - 1];
        if (last) setActiveId(last.id);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", handleScroll);
    };
  }, [doc.slug]);

  const jumpToHeading = (event: ReactMouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    const target = document.getElementById(id);
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    window.history.replaceState(null, "", `#${id}`);
    setActiveId(id);
  };

  return (
    <div className="docs-article-wrap">
      <div className="docs-article-layout">
        <article className="docs-article" ref={articleRef}>
          <header className="docs-article-head">
            <div className="docs-article-crumbs">
              <Link href="/docs" className="docs-article-crumb-link">
                Docs
              </Link>
              <span className="docs-article-crumb-sep" aria-hidden="true">
                /
              </span>
              <span>{doc.category}</span>
              <span className="docs-article-crumb-sep" aria-hidden="true">
                /
              </span>
              <span className="docs-article-crumb-current">{doc.title}</span>
            </div>
            <h1 className="docs-article-title">{doc.title}</h1>
            <p className="docs-article-lead">{doc.summary}</p>
            <div className="docs-article-meta">
              <span>Updated {doc.updated}</span>
              <span className="docs-article-meta-sep" aria-hidden="true">
                /
              </span>
              <span>{doc.category}</span>
            </div>
            <div className="docs-article-mobilecopy">
              <CopyPageButton markdown={markdown} />
            </div>
          </header>

          <div className="docs-prose">
            {doc.blocks.map((block, index) => (
              <ArticleBlock key={index} block={block} />
            ))}
          </div>

          <nav className="docs-prevnext" aria-label="Previous and next documentation pages">
            {prev ? (
              <Link href={getDocHref(prev.slug)} className="docs-prevnext-card">
                <span className="docs-prevnext-label">← Previous</span>
                <span className="docs-prevnext-title">{prev.title}</span>
              </Link>
            ) : (
              <span className="docs-prevnext-spacer" aria-hidden="true" />
            )}
            {next ? (
              <Link
                href={getDocHref(next.slug)}
                className="docs-prevnext-card docs-prevnext-card--next"
              >
                <span className="docs-prevnext-label">Next →</span>
                <span className="docs-prevnext-title">{next.title}</span>
              </Link>
            ) : (
              <span className="docs-prevnext-spacer" aria-hidden="true" />
            )}
          </nav>
        </article>

        <nav className="docs-toc" aria-label="On this page">
          <div className="docs-toc-head">
            <CopyPageButton markdown={markdown} />
            <span className="docs-toc-label">On this page</span>
          </div>
          <div className="docs-toc-nav">
            {headings.map((heading) => {
              const active = activeId === heading.id;
              return (
                <a
                  key={heading.id}
                  href={`#${heading.id}`}
                  className={`docs-toc-link ${
                    heading.level === 3 ? "docs-toc-link--h3" : ""
                  } ${active ? "is-active" : ""}`}
                  aria-current={active ? "location" : undefined}
                  onClick={(event) => jumpToHeading(event, heading.id)}
                >
                  {heading.text}
                </a>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
};
