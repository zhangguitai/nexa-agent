import { memo, type ReactNode } from "react";

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  while (match) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith("**")) {
      nodes.push(<strong key={match.index + "-strong"}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<code key={match.index + "-code"}>{token.slice(1, -1)}</code>);
    }
    lastIndex = match.index + token.length;
    match = pattern.exec(text);
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

export const Markdown = memo(function Markdown({ content }: { content: string }) {
  const lines = String(content || "").split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: string[] = [];

  const flushList = () => {
    if (!listType || !listItems.length) {
      listType = null;
      listItems = [];
      return;
    }
    const Tag = listType;
    blocks.push(
      <Tag key={"list-" + blocks.length}>
        {listItems.map((item, index) => (
          <li key={index}>{renderInline(item)}</li>
        ))}
      </Tag>,
    );
    listType = null;
    listItems = [];
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      return;
    }
    if (line.startsWith("### ")) {
      flushList();
      blocks.push(<h4 key={blocks.length}>{renderInline(line.slice(4))}</h4>);
      return;
    }
    if (line.startsWith("## ")) {
      flushList();
      blocks.push(<h3 key={blocks.length}>{renderInline(line.slice(3))}</h3>);
      return;
    }
    if (line.startsWith("# ")) {
      flushList();
      blocks.push(<h2 key={blocks.length}>{renderInline(line.slice(2))}</h2>);
      return;
    }
    if (line.startsWith("> ")) {
      flushList();
      blocks.push(<blockquote key={blocks.length}>{renderInline(line.slice(2))}</blockquote>);
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      if (listType !== "ul") flushList();
      listType = "ul";
      listItems.push(line.replace(/^[-*]\s+/, ""));
      return;
    }
    if (/^\d+\.\s+/.test(line)) {
      if (listType !== "ol") flushList();
      listType = "ol";
      listItems.push(line.replace(/^\d+\.\s+/, ""));
      return;
    }
    flushList();
    blocks.push(<p key={blocks.length}>{renderInline(line)}</p>);
  });
  flushList();
  return <div className="md-content">{blocks}</div>;
});
