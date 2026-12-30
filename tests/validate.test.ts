import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CATALOG,
  createCatalog,
  catalogDoc,
  compileSchema,
  InvalidSchemaError,
  validateViewSpec,
  isSafeUrl,
} from "../src/index.js";

const jsScheme = ["java", "script:"].join("");
const vbScheme = ["vb", "script:"].join("");

describe("catalog", () => {
  it("exposes all built-in semantic components", () => {
    for (const name of [
      "Card",
      "Stack",
      "Text",
      "Stat",
      "Badge",
      "Alert",
      "Table",
      "Link",
      "Divider",
    ]) {
      assert.equal(Object.hasOwn(DEFAULT_CATALOG, name), true, `missing ${name}`);
    }
    const doc = catalogDoc();
    assert.match(doc, /Card\(/);
    assert.match(doc, /Link\(/);
  });

  it("rejects reserved and prototype-polluting names in createCatalog", () => {
    for (const bad of ["__proto__", "constructor", "prototype", "__error", "toString"]) {
      assert.throws(
        () =>
          createCatalog({
            [bad]: {
              description: "bad",
              propsSchema: { type: "object", properties: {} },
              children: "none",
            },
          }),
        /Reserved component name/,
      );
    }
  });

  it("rejects dangerous prop keys in createCatalog", () => {
    assert.throws(
      () =>
        createCatalog({
          Box: {
            description: "bad",
            propsSchema: {
              type: "object",
              properties: { dangerouslySetInnerHTML: { type: "object" } },
            },
            children: "none",
          },
        }),
      /Dangerous prop key/,
    );
  });
});

describe("compileSchema", () => {
  it("compiles Draft 2020-12 schemas and strips conflicting $schema tags", () => {
    const fn = compileSchema({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    });
    assert.equal(fn({ id: "abc" }), true);
    assert.equal(fn({}), false);
  });

  it("throws InvalidSchemaError on malformed schemas", () => {
    assert.throws(
      () => compileSchema({ type: "not-a-real-type" }),
      InvalidSchemaError,
    );
  });
});

describe("isSafeUrl", () => {
  it("allows https, http, mailto, and single-slash relative paths", () => {
    assert.equal(isSafeUrl("https://example.com/report"), true);
    assert.equal(isSafeUrl("http://example.com"), true);
    assert.equal(isSafeUrl("mailto:security@example.com"), true);
    assert.equal(isSafeUrl("/dashboard/summary"), true);
  });

  it("rejects javascript, vbscript, data, protocol-relative, and obfuscated schemes", () => {
    assert.equal(isSafeUrl(`${jsScheme}alert(1)`), false);
    assert.equal(isSafeUrl(`  java\tscript:alert(1)`), false);
    assert.equal(isSafeUrl(`${vbScheme}msgbox(1)`), false);
    assert.equal(isSafeUrl("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeUrl("//evil.example.com/path"), false);
    assert.equal(isSafeUrl("file:///etc/passwd"), false);
    assert.equal(isSafeUrl(""), false);
    assert.equal(isSafeUrl(42), false);
  });
});

describe("validateViewSpec", () => {
  it("accepts a valid declarative view spec with $bind, $each, $if, and relative Link", () => {
    const issues = validateViewSpec({
      title: "Service Status",
      queries: { services: {} },
      tree: {
        component: "Card",
        props: { title: "Services" },
        children: [
          {
            component: "Stat",
            props: { label: "Total", value: { $bind: "$count(services)" } },
          },
          { component: "Divider" },
          { component: "Link", props: { label: "Docs", href: "/docs/status" } },
          {
            $each: "services",
            template: {
              component: "Stack",
              props: { direction: "horizontal", gap: "sm" },
              children: [
                { component: "Text", props: { text: { $bind: "$item.name" } } },
                {
                  $if: "$item.healthy",
                  then: { component: "Badge", props: { text: "OK", variant: "default" } },
                  else: { component: "Badge", props: { text: "DOWN", variant: "destructive" } },
                },
              ],
            },
          },
        ],
      },
    });
    assert.deepEqual(issues, []);
  });

  it("rejects Object.prototype names as components", () => {
    for (const component of ["constructor", "toString", "valueOf", "hasOwnProperty"]) {
      const issues = validateViewSpec({
        title: "Proto test",
        tree: { component },
      });
      assert.equal(issues.some((i) => i.keyword === "component"), true, component);
    }

    const protoNode: Record<string, unknown> = { title: "Proto key test" };
    const tree: Record<string, unknown> = {};
    Object.defineProperty(tree, "component", { value: "__proto__", enumerable: true });
    protoNode.tree = tree;
    const issues = validateViewSpec(protoNode);
    assert.equal(issues.some((i) => i.keyword === "component"), true);
  });

  it("rejects dangerous prop keys in both literal and $bind props", () => {
    for (const key of [
      "constructor",
      "prototype",
      "dangerouslySetInnerHTML",
      "innerHTML",
      "outerHTML",
    ]) {
      const litProps: Record<string, unknown> = { text: "hi" };
      Object.defineProperty(litProps, key, { value: "x", enumerable: true });
      const litIssues = validateViewSpec({
        title: "Lit",
        tree: { component: "Text", props: litProps },
      });
      assert.equal(
        litIssues.some((i) => i.keyword === "forbiddenProp"),
        true,
        `literal ${key}`,
      );

      const bindProps: Record<string, unknown> = { text: "hi" };
      Object.defineProperty(bindProps, key, {
        value: { $bind: "'x'" },
        enumerable: true,
      });
      const bindIssues = validateViewSpec({
        title: "Bind",
        tree: { component: "Text", props: bindProps },
      });
      assert.equal(
        bindIssues.some((i) => i.keyword === "forbiddenProp"),
        true,
        `$bind ${key}`,
      );
    }

    // Explicit __proto__ own property via JSON.parse
    const parsed = JSON.parse(
      '{"title":"Proto","tree":{"component":"Text","props":{"text":"hi","__proto__":{"polluted":true}}}}',
    );
    const issues = validateViewSpec(parsed);
    assert.equal(issues.some((i) => i.keyword === "forbiddenProp"), true);
  });

  it("rejects unsafe literal URLs in Link.href", () => {
    const issues = validateViewSpec({
      title: "Bad link",
      tree: {
        component: "Link",
        props: { label: "Click", href: `${jsScheme}alert(1)` },
      },
    });
    assert.equal(issues.some((i) => i.keyword === "safeUrl"), true);
  });

  it("rejects unknown props in both literal and $bind positions", () => {
    const issues = validateViewSpec({
      title: "Unknown props",
      tree: {
        component: "Text",
        props: { text: "ok", onClick: "alert(1)", style: { $bind: "'color:red'" } },
      },
    });
    assert.equal(
      issues.filter((i) => i.keyword === "additionalProperties").length,
      2,
    );
  });

  it("rejects inherited Object.prototype keys in $bind props", () => {
    const issues = validateViewSpec({
      title: "Inherited bind key",
      tree: {
        component: "Text",
        props: { text: "ok", toString: { $bind: "'x'" } },
      },
    });
    assert.equal(issues.some((i) => i.keyword === "additionalProperties"), true);
  });

  it("rejects invalid JSONata syntax and oversized expressions", () => {
    const badSyntax = validateViewSpec({
      title: "Bad JSONata",
      tree: { component: "Text", props: { text: { $bind: "a + (" } } },
    });
    assert.equal(badSyntax.some((i) => i.keyword === "jsonata"), true);

    const tooLong = validateViewSpec(
      {
        title: "Long JSONata",
        tree: { component: "Text", props: { text: { $bind: `'${"a".repeat(200)}'` } } },
      },
      { limits: { maxExpressionLength: 50 } },
    );
    assert.equal(tooLong.some((i) => i.keyword === "maxExpressionLength"), true);
  });

  it("rejects children on leaf components and disallowed nesting in custom catalogs", () => {
    const leafIssues = validateViewSpec({
      title: "Leaf children",
      tree: {
        component: "Text",
        props: { text: "leaf" },
        children: [{ component: "Divider" }],
      },
    });
    assert.equal(leafIssues.some((i) => i.keyword === "children"), true);

    const custom = createCatalog({
      Tabs: {
        description: "tabs",
        propsSchema: { type: "object", properties: {}, additionalProperties: false },
        children: ["Tab"],
      },
      Tab: {
        description: "tab",
        propsSchema: {
          type: "object",
          properties: { label: { type: "string" } },
          required: ["label"],
          additionalProperties: false,
        },
        children: "none",
      },
      Other: {
        description: "other",
        propsSchema: { type: "object", properties: {}, additionalProperties: false },
        children: "none",
      },
    });
    const nestIssues = validateViewSpec(
      {
        title: "Bad nest",
        tree: { component: "Tabs", children: [{ component: "Other" }] },
      },
      { catalog: custom },
    );
    assert.equal(nestIssues.some((i) => i.keyword === "children"), true);
  });

  it("enforces maxDepth and maxNodes limits", () => {
    let deep: Record<string, unknown> = { component: "Divider" };
    for (let i = 0; i < 6; i++) {
      deep = { component: "Card", children: [deep] };
    }
    const depthIssues = validateViewSpec(
      { title: "Deep", tree: deep },
      { limits: { maxDepth: 4 } },
    );
    assert.equal(depthIssues.some((i) => i.keyword === "maxDepth"), true);

    const wide = {
      component: "Stack",
      children: Array.from({ length: 10 }, () => ({ component: "Divider" })),
    };
    const nodeIssues = validateViewSpec(
      { title: "Wide", tree: wide },
      { limits: { maxNodes: 5 } },
    );
    assert.equal(nodeIssues.some((i) => i.keyword === "maxNodes"), true);
  });

  it("rejects backslash-prefixed relative URLs in isSafeUrl and Link.href", () => {
    assert.equal(isSafeUrl("/\\evil.com"), false);
    assert.equal(isSafeUrl("/\\/evil.com"), false);
    assert.equal(isSafeUrl("/docs/getting-started"), true);

    for (const href of ["/\\evil.com", "/\\/evil.com"]) {
      const issues = validateViewSpec({
        title: "Backslash link",
        tree: { component: "Link", props: { label: "Click", href } },
      });
      assert.equal(issues.some((i) => i.keyword === "safeUrl"), true);
    }
  });

  it("rejects $eval, lambdas, oversized/dynamic ranges, and excessive AST nodes", () => {
    const evalIssues = validateViewSpec({
      title: "Eval",
      tree: { component: "Text", props: { text: { $bind: '$eval("1+1")' } } },
    });
    assert.equal(evalIssues.some((i) => i.keyword === "unsafeExpression"), true);

    const lambdaIssues = validateViewSpec({
      title: "Lambda",
      tree: {
        component: "Text",
        props: { text: { $bind: "($f := function($n){$f($n)}; $f(1))" } },
      },
    });
    assert.equal(lambdaIssues.some((i) => i.keyword === "unsafeExpression"), true);

    const rangeIssues = validateViewSpec({
      title: "Range",
      tree: { component: "Text", props: { text: { $bind: "[1..100000]" } } },
    });
    assert.equal(rangeIssues.some((i) => i.keyword === "unsafeExpression"), true);

    const dynRangeIssues = validateViewSpec({
      title: "Dynamic range",
      tree: { component: "Text", props: { text: { $bind: "[1..n]" } } },
    });
    assert.equal(dynRangeIssues.some((i) => i.keyword === "unsafeExpression"), true);

    const astIssues = validateViewSpec(
      {
        title: "Huge AST",
        tree: { component: "Text", props: { text: { $bind: "1+1+1+1+1+1+1+1" } } },
      },
      { limits: { maxAstNodes: 5 } },
    );
    assert.equal(astIssues.some((i) => i.keyword === "unsafeExpression"), true);
  });
});
