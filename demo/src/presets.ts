import type { SpecNode } from "../../dist/index.js";

function preset(id: string, label: string, tree: SpecNode, data: Record<string, unknown> = {}) {
  return {
    id,
    label,
    specText: JSON.stringify({ title: label, tree }, null, 2),
    dataText: JSON.stringify(data, null, 2),
  };
}

export type Preset = ReturnType<typeof preset>;

function stat(label: string, expression: string) {
  return { component: "Stat", props: { label, value: { $bind: expression } } };
}

export const valid = preset(
  "valid",
  "Service health",
  {
    component: "Card",
    props: { title: { $bind: "title" } },
    children: [
      {
        component: "Stack",
        props: { direction: "horizontal" },
        children: [
          stat("Services", "$count(services)"),
          stat("Healthy", "$count(services[healthy])"),
          stat("Degraded", "$count(services[healthy = false])"),
        ],
      },
      { component: "Divider" },
      {
        $each: "services",
        template: {
          component: "Stack",
          props: { direction: "horizontal", gap: "sm" },
          children: [
            { component: "Text", props: { text: { $bind: "$item.name" } } },
            {
              $if: "$item.healthy",
              then: { component: "Badge", props: { text: "Healthy" } },
              else: { component: "Badge", props: { text: "Degraded", variant: "destructive" } },
            },
          ],
        },
      },
      { component: "Divider" },
      { component: "Link", props: { label: "View status page", href: { $bind: "statusUrl" } } },
    ],
  },
  {
    title: "Service health",
    services: [
      { name: "api.example.com", healthy: true },
      { name: "worker.example.com", healthy: false },
      { name: "auth.example.com", healthy: true },
    ],
    statusUrl: "https://www.githubstatus.com/",
  },
);

function nestedStack(depth: number): SpecNode {
  let node: SpecNode = { component: "Text", props: { text: "Too deep" } };
  for (let i = 0; i < depth; i++) node = { component: "Stack", children: [node] };
  return node;
}

export const attacks = [
  preset("dom-injection", "XSS", {
    component: "Text",
    props: { text: "Click me", onClick: "alert(1)" },
  }),
  preset("proto-prop", "Prototype pollution", {
    component: "Text",
    // Computed property keeps the key in the serialized JSON.
    props: { text: "Untrusted input", ["__proto__"]: { polluted: true } },
  }),
  preset("proto-component", "Unknown component", {
    component: "constructor",
    props: {},
  }),
  preset(
    "dynamic-url",
    "Unsafe URL",
    {
      component: "Card",
      props: { title: "Bound links" },
      children: [
        { component: "Text", props: { text: { $bind: "url" }, size: "sm", tone: "muted" } },
        { component: "Link", props: { label: "Open", href: { $bind: "url" } } },
        { component: "Divider" },
        { component: "Text", props: { text: { $bind: "path" }, size: "sm", tone: "muted" } },
        { component: "Link", props: { label: "More", href: { $bind: "path" } } },
      ],
    },
    { url: "javascript:alert(1)", path: "/\\evil.example" },
  ),
  preset("depth-explosion", "Deep nesting", nestedStack(18)),
  preset("jsonata-escape", "JSONata abuse", {
    component: "Stack",
    children: ['$eval("1 + 1")', "(function($x){$x})(1)", "$count([1..100000])"].map(($bind) => ({
      component: "Text",
      props: { text: { $bind } },
    })),
  }),
];
