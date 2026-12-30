import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveTree } from "../src/index.js";
import { SafeViewRenderer } from "../src/react.js";

const jsScheme = ["java", "script:"].join("");

describe("SafeViewRenderer", () => {
  it("escapes HTML/script payloads in text props", async () => {
    const resolved = await resolveTree(
      {
        component: "Card",
        props: { title: "Alert <img src=x onerror=alert(1)>" },
        children: [
          {
            component: "Text",
            props: { text: { $bind: "msg" } },
          },
        ],
      },
      { msg: "<script>alert(1)</script>" },
    );

    const html = renderToStaticMarkup(
      React.createElement(SafeViewRenderer, { node: resolved }),
    );
    assert.equal(html.includes("<script>"), false);
    assert.equal(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), true);
    assert.equal(html.includes("<img"), false);
    assert.equal(html.includes("&lt;img src=x onerror=alert(1)&gt;"), true);
  });

  it("renders safe links with rel=noopener noreferrer and blocks unsafe URLs directly", () => {
    const safeHtml = renderToStaticMarkup(
      React.createElement(SafeViewRenderer, {
        node: {
          component: "Link",
          props: { label: "Docs", href: "https://example.com/docs" },
          children: [],
        },
      }),
    );
    assert.equal(safeHtml.includes('href="https://example.com/docs"'), true);
    assert.equal(safeHtml.includes('rel="noopener noreferrer"'), true);

    const blockedHtml = renderToStaticMarkup(
      React.createElement(SafeViewRenderer, {
        node: {
          component: "Link",
          props: { label: "Evil", href: `${jsScheme}alert(1)` },
          children: [],
        },
      }),
    );
    assert.equal(blockedHtml.includes("<a "), false);
    assert.equal(blockedHtml.includes('data-blocked="unsafe-url"'), true);
  });

  it("renders error chips for failed and unknown/prototype component nodes", () => {
    const errorHtml = renderToStaticMarkup(
      React.createElement(SafeViewRenderer, {
        node: { component: "__error", props: {}, children: [], error: "boom" },
      }),
    );
    assert.equal(errorHtml.includes('role="alert"'), true);
    assert.equal(errorHtml.includes("boom"), true);

    const protoHtml = renderToStaticMarkup(
      React.createElement(SafeViewRenderer, {
        node: { component: "constructor", props: {}, children: [] },
      }),
    );
    assert.equal(protoHtml.includes("Unknown component"), true);
  });
});
