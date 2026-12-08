import { useMemo } from "react";
import { Marked } from "marked";
import markedKatex from "marked-katex-extension";
import DOMPurify from "dompurify";
import "katex/dist/katex.min.css";

interface MarkdownPreviewProps {
  title: string;
  content: string;
  publishedDate?: string;
  tags?: string[];
}

const markedInstance = new Marked({
  gfm: true,
  breaks: true,
});

markedInstance.use(
  markedKatex({
    throwOnError: false,
    nonStandard: true,
  })
);

export function MarkdownPreview({
  title,
  content,
  publishedDate,
  tags = [],
}: MarkdownPreviewProps) {
  const html = useMemo(() => {
    const raw = markedInstance.parse(content || "") as string;
    return DOMPurify.sanitize(raw, {
      ADD_TAGS: ["iframe", "details", "summary", "figure", "figcaption", "mark"],
      ADD_ATTR: ["target", "rel", "class", "style", "open", "allowfullscreen"],
    });
  }, [content]);

  const formattedDate = useMemo(() => {
    if (!publishedDate) return "";
    const d = new Date(publishedDate);
    if (Number.isNaN(d.getTime())) return publishedDate;
    return d.toLocaleDateString("zh-TW", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }, [publishedDate]);

  return (
    <div className="preview-scroll">
      <article className="preview-article">
        {title && <h1 className="preview-title">{title}</h1>}
        {(formattedDate || tags.length > 0) && (
          <div className="preview-meta">
            {formattedDate && <time>{formattedDate}</time>}
            {tags.length > 0 && (
              <div className="preview-tags">
                {tags.map((tag) => (
                  <span key={tag} className="preview-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        <div
          className="preview-body"
          dangerouslySetInnerHTML={{
            __html: html || '<p class="preview-empty">即時預覽區域</p>',
          }}
        />
      </article>
    </div>
  );
}
