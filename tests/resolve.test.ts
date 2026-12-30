import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveTree } from "../src/index.js";

const jsScheme = ["java", "script:"].join("");

describe("resolveTree", () => {
  it("resolves $bind, $each, and $if expressions against data", async () => {
    const resolved = await resolveTree(
      {
        component: "Card",
        props: { title: "Summary" },
        children: [
          {
            component: "Stat",
            props: { label: "Count", value: { $bind: "$count(items)" } },
          },
          {
            $each: "items",
            template: {
              component: "Stack",
              children: [
                { component: "Text", props: { text: { $bind: "$item.name" } } },
                {
                  $if: "$item.active",
                  then: { component: "Badge", props: { text: "active" } },
                },
              ],
            },
          },
        ],
      },
      {
        items: [
          { name: "alpha", active: true },
          { name: "beta", active: false },
        ],
      },
    );

    assert.equal(resolved.component, "Card");
    assert.equal(resolved.error, undefined);
    assert.equal(resolved.children.length, 3);
    assert.equal(resolved.children[0]?.props.value, 2);
    assert.equal(resolved.children[1]?.children.length, 2);
    assert.equal(resolved.children[2]?.children.length, 1);
  });

  it("blocks unsafe URLs injected via $bind after resolution", async () => {
    const resolved = await resolveTree(
      {
        component: "Link",
        props: { label: "Docs", href: { $bind: "target" } },
      },
      { target: `${jsScheme}alert(1)` },
    );

    assert.equal(resolved.component, "__error");
    assert.match(resolved.error ?? "", /unsafe URL/i);
  });

  it("blocks wrong-typed props injected via $bind after resolution", async () => {
    const resolved = await resolveTree(
      {
        component: "Badge",
        props: { text: "ok", variant: { $bind: "variant" } },
      },
      { variant: "not-a-valid-variant" },
    );

    assert.equal(resolved.component, "__error");
    assert.match(resolved.error ?? "", /Badge props/);
  });

  it("fails closed on prototype-polluting component names and prop keys", async () => {
    const badComp = await resolveTree({ component: "constructor" }, {});
    assert.equal(badComp.component, "__error");

    const parsedProps = JSON.parse(
      '{"text":"ok","__proto__":{"polluted":true}}',
    );
    const badProp = await resolveTree(
      { component: "Text", props: parsedProps },
      {},
    );
    assert.equal(badProp.component, "__error");
    assert.match(badProp.error ?? "", /forbidden prop key/i);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  it("returns bounded error nodes on $each explosion, maxDepth, and maxNodes", async () => {
    const tooMany = await resolveTree(
      {
        component: "Stack",
        children: [
          {
            $each: "rows",
            template: { component: "Text", props: { text: { $bind: "$item" } } },
          },
        ],
      },
      { rows: Array.from({ length: 50 }, (_, i) => `row-${i}`) },
      { limits: { maxEachItems: 10 } },
    );
    assert.equal(tooMany.children[0]?.component, "__error");
    assert.match(tooMany.children[0]?.error ?? "", /maxEachItems/);

    let deep: { component: string; children?: Array<typeof deep> } = {
      component: "Divider",
    };
    for (let i = 0; i < 6; i++) {
      deep = { component: "Card", children: [deep] };
    }
    const depthLimited = await resolveTree(deep, {}, { limits: { maxDepth: 3 } });
    const leafAtLimit =
      depthLimited.children[0]?.children[0]?.children[0]?.children[0];
    assert.equal(leafAtLimit?.component, "__error");
    assert.match(leafAtLimit?.error ?? "", /maxDepth/);

    const nodeLimited = await resolveTree(
      {
        component: "Stack",
        children: Array.from({ length: 10 }, () => ({ component: "Divider" })),
      },
      {},
      { limits: { maxNodes: 4 } },
    );
    assert.equal(
      nodeLimited.children.some(
        (c) => c.component === "__error" && /maxNodes/.test(c.error ?? ""),
      ),
      true,
    );
  });

  it("fails closed on invalid or oversized JSONata expressions", async () => {
    const badExpr = await resolveTree(
      { component: "Text", props: { text: { $bind: "a + (" } } },
      {},
    );
    assert.equal(badExpr.component, "__error");

    const longExpr = await resolveTree(
      { component: "Text", props: { text: { $bind: `'${"x".repeat(100)}'` } } },
      {},
      { limits: { maxExpressionLength: 20 } },
    );
    assert.equal(longExpr.component, "__error");
    assert.match(longExpr.error ?? "", /maxExpressionLength/);
  });

  it("rejects $eval, recursive lambdas, and oversized ranges during resolution", async () => {
    const evalNode = await resolveTree(
      { component: "Text", props: { text: { $bind: '$eval("1+1")' } } },
      {},
    );
    assert.equal(evalNode.component, "__error");
    assert.match(evalNode.error ?? "", /eval/i);

    const lambdaNode = await resolveTree(
      { component: "Text", props: { text: { $bind: "($f := function($n){$f($n)}; $f(1))" } } },
      {},
    );
    assert.equal(lambdaNode.component, "__error");
    assert.match(lambdaNode.error ?? "", /lambda/i);

    const rangeNode = await resolveTree(
      { component: "Text", props: { text: { $bind: "[1..100000]" } } },
      {},
    );
    assert.equal(rangeNode.component, "__error");
    assert.match(rangeNode.error ?? "", /maxEachItems/i);
  });
});
