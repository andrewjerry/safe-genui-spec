import { useLayoutEffect, useRef } from "react";

const HIGHLIGHT_LIMIT = 32_768;

function highlight(line: string) {
  // Tokenize for display only. Parsing and validation stay in the worker.
  return line.split(/("(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b)/g).map((token, i, parts) => {
    if (i % 2 === 0) return token;
    const key = parts[i + 1]?.trimStart().startsWith(":");
    return (
      <span key={i} className={key ? "key" : "literal"}>
        {token}
      </span>
    );
  });
}

function Code({ text }: { text: string }) {
  return text.split("\n").map((line, index) => (
    <span className="line" key={index}>
      {line ? highlight(line) : "\n"}
    </span>
  ));
}

export function Tree({ text }: { text: string }) {
  return (
    <pre className="code" tabIndex={0} aria-label="Resolved tree JSON" translate="no">
      {text.length < HIGHLIGHT_LIMIT ? <Code text={text} /> : text}
    </pre>
  );
}

type EditorProps = {
  label: string;
  value: string;
  onChange: (text: string) => void;
};

export function Editor({ label, value, onChange }: EditorProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const overlay = useRef<HTMLPreElement>(null);
  const colored = value.length < HIGHLIGHT_LIMIT;

  function syncScroll() {
    if (overlay.current && input.current) overlay.current.scrollTop = input.current.scrollTop;
  }
  useLayoutEffect(syncScroll, [value]);

  return (
    <div className="editor" translate="no">
      {colored && (
        <pre className="code" ref={overlay} aria-hidden="true">
          <Code text={value} />
        </pre>
      )}
      <textarea
        ref={input}
        className="code"
        name={label}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        value={value}
        onScroll={syncScroll}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
