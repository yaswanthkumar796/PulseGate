import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CopyButton({ text, title = "Copy to clipboard", size = 13 }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e) => {
    e.stopPropagation();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(String(text));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      className="icon-btn"
      title={copied ? "Copied!" : title}
      aria-label={title}
      onClick={handleCopy}
    >
      {copied ? (
        <Check size={size} style={{ color: "var(--accent-emerald)" }} />
      ) : (
        <Copy size={size} />
      )}
    </button>
  );
}
